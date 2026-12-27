import Foundation
import AVFoundation
import VideoToolbox
import ImageIO
import ScreenCaptureKit
import Speech

// The WebKit bridge and all state changes run on the main queue. A fresh delegate
// per start prevents results from an old picker, stream or recognizer being reused.
final class NativeCapture: NSObject {
    private let emit: ([String: Any]) -> Void
    private var current: CaptureSession?

    private let rehearsal: Rehearsal?

    init(rehearsal: Rehearsal? = nil, emit: @escaping ([String: Any]) -> Void) {
        self.rehearsal = rehearsal
        self.emit = emit
    }

    static func testSpeech() -> Int32 { CaptureSession.testSpeech() }

    func handle(_ command: [String: Any]) {
        if !Thread.isMainThread {
            DispatchQueue.main.async { [weak self] in self?.handle(command) }
            return
        }
        switch command["op"] as? String {
        case "start":
            stop()
            guard let value = command["source"] as? String, let source = CaptureSource(rawValue: value) else {
                emit(["type": "error", "text": "Choose a capture source."])
                return
            }
            let session = CaptureSession(source, language: command["language"] as? String ?? "en-US") { [weak self] event in
                if let kind = event["type"] as? String, kind == "ended" || kind == "error" {
                    self?.current = nil
                }
                self?.emit(event)
            }
            current = session
            session.rehearsal = rehearsal
            session.start()
        case "pause": current?.pause()
        case "resume": current?.resume()
        case "stop": stop()
        default: break
        }
    }

    func stop() {
        if !Thread.isMainThread {
            DispatchQueue.main.async { [weak self] in self?.stop() }
            return
        }
        current?.stop()
        current = nil
    }
}

private enum CaptureSource: String { case tab, screen, mic }

// A muted Zoom window can keep delivering valid, entirely silent PCM. Reject
// malformed samples before handing them to Speech and distinguish silence from
// missing data before starting a new recognition task.
struct CaptureAudio {
    private var lastSignal: TimeInterval?
    private var nextWarning: TimeInterval?

    init(start: TimeInterval) { nextWarning = start + 10 }

    mutating func signal(at time: TimeInterval) {
        lastSignal = time
        nextWarning = time + 45
    }

    mutating func warnIfSilent(at time: TimeInterval) -> Bool {
        guard let nextWarning, time >= nextWarning else { return false }
        self.nextWarning = nil // once per silent interval, including after resume
        return true
    }

    func recentlyActive(at time: TimeInterval) -> Bool {
        guard let lastSignal else { return false }
        return time - lastSignal < 0.55
    }

    static func audible(_ sample: CMSampleBuffer) -> Bool? { level(sample).map { $0 > 0.001 } }

    // The peak, so digital silence can be told apart from a quiet line.
    static func level(_ sample: CMSampleBuffer) -> Float? {
        guard sample.isValid, sample.dataReadiness == .ready, sample.numSamples > 0,
              let format = sample.formatDescription, format.mediaType == .audio,
              let audio = format.audioStreamBasicDescription,
              audio.mFormatID == kAudioFormatLinearPCM, audio.mSampleRate > 0,
              audio.mChannelsPerFrame > 0, audio.mBytesPerFrame > 0,
              audio.mFormatFlags & kAudioFormatFlagIsBigEndian == 0 else { return nil }
        let isFloat = audio.mFormatFlags & kAudioFormatFlagIsFloat != 0
        let isSigned = audio.mFormatFlags & kAudioFormatFlagIsSignedInteger != 0
        let bytes = Int(audio.mBitsPerChannel / 8)
        guard (isFloat && bytes == 4) || (isSigned && (bytes == 2 || bytes == 4)) else { return nil }
        return try? sample.withAudioBufferList { list, _ -> Float? in
            var channels = 0
            var peak: Float = 0
            for buffer in list {
                let count = Int(buffer.mNumberChannels)
                let size = Int(buffer.mDataByteSize)
                guard count > 0, let data = buffer.mData, size / bytes / count >= sample.numSamples else { return nil }
                channels += count
                let samples = UnsafeRawBufferPointer(start: data, count: size)
                for offset in stride(from: 0, to: sample.numSamples * count * bytes, by: bytes) {
                    if isFloat {
                        let value = samples.loadUnaligned(fromByteOffset: offset, as: Float.self)
                        guard value.isFinite else { return nil }
                        peak = max(peak, abs(value))
                    } else if bytes == 2 {
                        peak = max(peak, Float(samples.loadUnaligned(fromByteOffset: offset, as: Int16.self).magnitude) / 32_768)
                    } else {
                        peak = max(peak, Float(samples.loadUnaligned(fromByteOffset: offset, as: Int32.self).magnitude) / 2_147_483_648)
                    }
                }
            }
            return channels == Int(audio.mChannelsPerFrame) ? peak : nil
        }
    }

    // Everything connected to Mac audio. Reading the list needs no permission.
    static func processes() -> Set<AudioObjectID> {
        var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyProcessObjectList,
                                                 mScope: kAudioObjectPropertyScopeGlobal,
                                                 mElement: kAudioObjectPropertyElementMain)
        let system = AudioObjectID(kAudioObjectSystemObject)
        let width = MemoryLayout<AudioObjectID>.size
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr, size > 0 else { return [] }
        var list = [AudioObjectID](repeating: 0, count: Int(size) / width)
        guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &list) == noErr else { return [] }
        return Set(list.prefix(Int(size) / width))
    }

    // Copy the synthesized mono buffers while the voice callback owns them.
    static func syntheticSample(_ pcm: AVAudioPCMBuffer, at time: CMTime) throws -> CMSampleBuffer {
        let data = pcm.audioBufferList.pointee.mBuffers
        guard pcm.frameLength > 0, pcm.format.channelCount == 1, let base = data.mData else {
            throw CocoaError(.fileReadCorruptFile)
        }
        let block = try CMBlockBuffer(length: Int(data.mDataByteSize))
        try block.replaceDataBytes(with: UnsafeRawBufferPointer(start: base, count: Int(data.mDataByteSize)))
        let duration = CMTime(value: 1, timescale: CMTimeScale(pcm.format.sampleRate))
        let timing = CMSampleTimingInfo(duration: duration, presentationTimeStamp: time, decodeTimeStamp: .invalid)
        return try CMSampleBuffer(dataBuffer: block, formatDescription: pcm.format.formatDescription,
                                  numSamples: Int(pcm.frameLength), sampleTimings: [timing],
                                  sampleSizes: [Int(pcm.format.streamDescription.pointee.mBytesPerFrame)])
    }
}

// Do not cut off an unfinished question just because partial results stopped
// changing. A noisy room still needs a bounded delay before an answer.
struct CaptureSpeech {
    enum Action { case wait, drain, commit }
    private(set) var id = 0
    private(set) var draining = false
    private var started: TimeInterval = 0
    private var updated: TimeInterval = 0
    private var text = ""
    private var earlier = ""

    mutating func begin(at time: TimeInterval) -> Int {
        started = time
        return id
    }

    mutating func update(_ value: String, at time: TimeInterval) -> String? {
        let clean = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, text != clean else { return nil }
        // Some systems restart the text after a pause without a final result.
        let old = Self.words(text), new = Self.words(clean)
        if old.count >= 3, new.count * 2 <= old.count, new.first != old.first { earlier += text + " " }
        else if !earlier.isEmpty, new.starts(with: Self.words(earlier).prefix(3)) { earlier = "" }
        text = clean
        if !draining { updated = time }
        return earlier + clean
    }

    private static func words(_ value: String) -> [Substring] {
        value.lowercased().split { !$0.isLetter && !$0.isNumber && $0 != "'" }
    }

    mutating func tick(at time: TimeInterval, active: Bool) -> Action {
        if draining { return time - updated >= 1 ? .commit : .wait }
        let punctuated = text.last.map { "?!。？！.".contains($0) } ?? false
        let question = text.last.map { "?？".contains($0) } ?? false
        let quiet = active ? (question ? 1.3 : 3) : punctuated ? 1.1 : 1.8
        // Prefer a natural gap as Apple's one-minute task limit approaches, and
        // replace a request that only heard noise before a question needs it.
        let limit: TimeInterval = text.isEmpty ? (active ? 40 : 20) : active ? 57 : 52
        guard (!text.isEmpty && time - updated >= quiet) || time - started >= limit else { return .wait }
        draining = true
        updated = time
        return .drain
    }

    enum Route { case current, next, drop }

    /// Which request hears the next buffer. Collect the next words while the
    /// previous request drains or retries, but don't burn recognition requests
    /// during long periods of silence.
    func route(open: Bool, waiting: Bool, audible: Bool) -> Route {
        if open && !draining { return .current }
        return waiting || audible ? .next : .drop
    }

    mutating func end() -> String {
        id += 1
        draining = false
        defer { text = ""; earlier = "" }
        return earlier + text
    }
}

enum CaptureFrame {
    case keep, clear, encode

    static func action(status: SCFrameStatus?, validImage: Bool, displayedAt: UInt64? = nil,
                       resumedAt: UInt64 = 0) -> CaptureFrame {
        switch status {
        case .idle: return .keep
        case .started, .complete:
            // ScreenCaptureKit timestamps and mach_absolute_time use the same
            // ticks. A frame queued during pause can arrive after resume.
            if let displayedAt, displayedAt < resumedAt { return .keep }
            return validImage ? .encode : .clear
        default: return .clear
        }
    }

    static func jpeg(_ frame: CVPixelBuffer) -> String? {
        // ScreenCaptureKit already provides BGRA pixels. This path does not
        // depend on a Metal rendering context being available to the overlay.
        var source: CGImage?
        guard VTCreateCGImageFromCVPixelBuffer(frame, options: nil, imageOut: &source) == noErr,
              let source, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        var scale = min(1, 1600 / Double(source.width), 1100 / Double(source.height))
        for quality in [0.84, 0.72, 0.60] {
            let width = max(1, Int(Double(source.width) * scale))
            let height = max(1, Int(Double(source.height) * scale))
            guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                          bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
            else { return nil }
            context.draw(source, in: CGRect(x: 0, y: 0, width: width, height: height))
            let data = NSMutableData()
            guard let image = context.makeImage(),
                  let target = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil)
            else { return nil }
            CGImageDestinationAddImage(target, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
            if CGImageDestinationFinalize(target), data.length < 749_970 {
                return "data:image/jpeg;base64," + (data as Data).base64EncodedString()
            }
            scale *= 0.72
        }
        return nil
    }
}

private final class CaptureSession: NSObject, SCContentSharingPickerObserver, SCStreamDelegate,
                                    SCStreamOutput, AVCaptureAudioDataOutputSampleBufferDelegate {
    private let source: CaptureSource
    private let language: String
    private let emit: ([String: Any]) -> Void
    var rehearsal: Rehearsal?
    private var stopped = false
    private var paused = false
    private var ready = false
    private var picking = false
    private var ownsPicker = false
    private var stream: SCStream?
    private var configuration: SCStreamConfiguration?
    private var selectedFilter: SCContentFilter?
    private var canRefresh = true
    private var deadline: DispatchWorkItem?
    // A meeting outlives its window and its stream. `closed` means the user has
    // to choose again, `warned` that the interface still shows the interruption.
    private var closed = false
    private var warned = false
    private var attempts = 0
    private var startedAt: TimeInterval = 0
    private var grace: DispatchWorkItem?
    private var microphone: AVCaptureSession?
    private var micObserver: NSObjectProtocol?
    private let micQueue = DispatchQueue(label: "thinkly.microphone")
    private var recognizer: SFSpeechRecognizer?
    // macOS 26 path. Swift cannot store an @available type in a property.
    private var modern: (locale: Locale, format: AVAudioFormat)?
    private var engine: AnyObject?
    private var installing = false
    private var engineFailures: [TimeInterval] = []
    private var canListen: Bool { recognizer != nil || modern != nil || installing }
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var speech = CaptureSpeech()
    private var failures = 0
    private var onDeviceOnly = false
    private var retryAfter: TimeInterval = 0
    private var nextRequest: SFSpeechAudioBufferRecognitionRequest?
    private var audioTimer: DispatchSourceTimer?
    private var audioWarning: String?
    private var audio = CaptureAudio(start: 0)
    private var lastSound: TimeInterval = 0 // anything but digital silence
    private var heard = false
    private var silenceWarned = false
    private var processes = Set<AudioObjectID>()
    private var nextProcessCheck: TimeInterval = 0
    private var frameID = 0
    private var resumedAt: UInt64 = 0
    private var encoding = false
    private var firstFrame: String?
    private var queuedFrame: CVPixelBuffer?
    private var latest: CVPixelBuffer? // what the source shows now, also while paused
    private var hasFrame = false
    private let frames = DispatchQueue(label: "thinkly.frames", qos: .userInitiated)

    init(_ source: CaptureSource, language: String, emit: @escaping ([String: Any]) -> Void) {
        self.source = source
        self.language = language
        self.emit = emit
    }

    func start() {
        if rehearsal != nil && source != .tab {
            finish("The rehearsal requires the simulated meeting source.")
            return
        }
        if source == .screen { pickScreen(); return }
        guard #available(macOS 26.0, *) else { startLegacy(); return }
        let language = language
        // A slow model lookup must not leave Start on "Connecting…".
        expect(within: 6) { [weak self] in
            self?.installing = true
            self?.openSource()
        }
        Task { [weak self] in
            let locale = await LocalTranscriber.locale(for: language)
            var found: (Locale, AVAudioFormat)?
            var missing: Locale?
            if let locale {
                if await LocalTranscriber.installed(locale), let format = await LocalTranscriber.format(for: locale) {
                    found = (locale, format)
                } else { missing = locale }
            }
            await MainActor.run { [weak self, found, missing] in
                guard let self, !self.stopped else { return }
                let late = self.installing
                self.installing = false
                if !late { self.deadline?.cancel() }
                if let found { self.modern = (locale: found.0, format: found.1) }
                else if let missing { self.install(missing) }
                else if late { self.speechStopped("Apple speech recognition is unavailable for the selected language."); return }
                else { self.startLegacy(); return }
                if !late { self.openSource() }
                else if self.ready { self.listenModern() }
            }
        }
    }

    /// macOS does not always answer. Act if it stays silent.
    private func expect(within seconds: Double, otherwise: @escaping () -> Void) {
        deadline?.cancel()
        let item = DispatchWorkItem(block: otherwise)
        deadline = item
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: item)
    }

    private func openSource() {
        if let rehearsal, !rehearsal.window {
            becameReady()
            rehearsal.begin { [weak self] sample in
                guard let self, !self.stopped, !self.paused else { return }
                self.appendAudio(sample)
            }
            return
        }
        if source == .tab { pickScreen() } else { requestMicrophone() }
    }

    /// Let the meeting start while macOS fetches the chosen language once.
    @available(macOS 26.0, *)
    private func install(_ locale: Locale) {
        installing = true
        Task { [weak self] in
            var format: AVAudioFormat?
            if (try? await LocalTranscriber.install(locale)) != nil { format = await LocalTranscriber.format(for: locale) }
            await MainActor.run { [weak self, format] in
                guard let self, !self.stopped else { return }
                self.installing = false
                if let format {
                    self.modern = (locale: locale, format: format)
                    if self.ready && !self.paused { self.listenModern() }
                } else {
                    self.speechStopped("Could not download the speech model for this language. Check your connection.")
                }
            }
        }
    }

    private func startLegacy() {
        if rehearsal != nil {
            // Rehearsals must not prompt for speech access or silently route
            // their synthetic voice to a network recognizer.
            guard SFSpeechRecognizer.authorizationStatus() == .authorized,
                  let service = SFSpeechRecognizer(locale: Locale(identifier: language)),
                  service.isAvailable, service.supportsOnDeviceRecognition else {
                finish("The rehearsal needs an available on-device speech model.")
                return
            }
            onDeviceOnly = true
            recognizer = service
            openSource()
            return
        }
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            DispatchQueue.main.async {
                guard let self, !self.stopped else { return }
                if status == .restricted {
                    self.audioWarning = "Speech recognition is restricted on this Mac."
                } else if status != .authorized {
                    self.audioWarning = "Allow Thinkly in System Settings → Privacy & Security → Speech Recognition, then end this session and start it again."
                } else if let service = SFSpeechRecognizer(locale: Locale(identifier: self.language)), service.isAvailable {
                    self.recognizer = service
                } else {
                    self.audioWarning = "Apple speech recognition is unavailable for the selected language."
                }
                if self.source == .mic, let warning = self.audioWarning { self.finish(warning) }
                else { self.openSource() }
            }
        }
    }

    private func pickScreen() {
        if let rehearsal, rehearsal.window {
            picking = true
            rehearsal.pick { [weak self] filter in
                guard let self, self.picking, !self.stopped else { return }
                if let filter { self.picked(filter) } else { self.finish("The practice window was not found.") }
            }
            return
        }
        // The macOS picker grants permission for exactly the user-selected source.
        let picker = SCContentSharingPicker.shared
        var config = SCContentSharingPickerConfiguration()
        config.allowedPickerModes = [.singleWindow, .singleDisplay]
        config.allowsChangingSelectedContent = false
        // Our own transparent panel covers the display and is never the meeting.
        if let own = Bundle.main.bundleIdentifier { config.excludedBundleIDs = [own] }
        picker.defaultConfiguration = config
        // Choosing again can happen while the first stream still carries sound.
        picker.maximumStreamCount = stream == nil ? 1 : 2
        if !ownsPicker { picker.add(self) }
        ownsPicker = true
        picking = true
        picker.isActive = true
        picker.present()
        // Some macOS releases never report that the picker was cancelled.
        expect(within: 120) { [weak self] in self?.notPicked("No window was chosen. Choose a screen again.") }
    }

    private func notPicked(_ message: String) {
        guard picking, !stopped else { return }
        picking = false
        deadline?.cancel()
        if !ready { finish(message) }
        else if closed { windowLost("No window was chosen.") }
        else if stream == nil { recover() }
    }

    func contentSharingPicker(_ picker: SCContentSharingPicker, didCancelFor stream: SCStream?) {
        DispatchQueue.main.async { [weak self] in
            self?.notPicked("Screen selection was cancelled.")
        }
    }

    func contentSharingPickerStartDidFailWithError(_ error: Error) {
        DispatchQueue.main.async { [weak self] in
            self?.notPicked("The Mac screen picker could not start. Check Screen & System Audio Recording permissions.")
        }
    }

    func contentSharingPicker(_ picker: SCContentSharingPicker, didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.picking, !self.stopped else { return }
            picker.maximumStreamCount = 1
            self.picked(filter)
        }
    }

    private func picked(_ filter: SCContentFilter) {
        picking = false
        closed = false
        attempts = 0
        lastSound = now
        startScreen(filter)
    }

    private func startScreen(_ filter: SCContentFilter) {
        let settings = SCStreamConfiguration()
        let rect = filter.contentRect
        // A window can grow after it was chosen, so give it the full size now.
        let largest = filter.style == .window ? .infinity : max(CGFloat(filter.pointPixelScale), 1)
        let scale = min(largest, 1600 / max(rect.width, 1), 1100 / max(rect.height, 1))
        settings.width = rect.width > 0 ? max(2, Int(rect.width * scale)) : 1280
        settings.height = rect.height > 0 ? max(2, Int(rect.height * scale)) : 720
        settings.preservesAspectRatio = true
        settings.scalesToFit = filter.style == .window
        settings.minimumFrameInterval = CMTime(value: 2, timescale: 3)
        settings.pixelFormat = kCVPixelFormatType_32BGRA
        settings.queueDepth = 3
        settings.streamName = "Thinkly"
        settings.capturesAudio = canListen && source == .tab
        settings.channelCount = 1
        settings.sampleRate = 16_000

        stream?.stopCapture(completionHandler: nil)
        latest = nil
        resumedAt = 0 // a new stream has no frames from before a pause
        processes = CaptureAudio.processes()
        let next = SCStream(filter: filter, configuration: settings, delegate: self)
        selectedFilter = filter
        configuration = settings
        stream = next
        do {
            try next.addStreamOutput(self, type: .screen, sampleHandlerQueue: .main)
        } catch {
            startFailed("The selected screen could not be captured. Try a different window.")
            return
        }
        if settings.capturesAudio {
            do {
                try next.addStreamOutput(self, type: .audio, sampleHandlerQueue: .main)
            } catch {
                if ready { recover() } else { retryWithoutAudio(filter) }
                return
            }
        }
        expect(within: 30) { [weak self] in
            self?.startFailed("Screen sharing did not start. Try again, or choose a different window.")
        }
        next.startCapture { [weak self] error in
            DispatchQueue.main.async {
                guard let self, !self.stopped, self.stream === next else {
                    if error == nil { next.stopCapture(completionHandler: nil) }
                    return
                }
                self.deadline?.cancel()
                if let error {
                    if !self.ready && settings.capturesAudio && (error as NSError).code == SCStreamError.Code.failedToStartAudioCapture.rawValue {
                        self.retryWithoutAudio(filter)
                    } else {
                        self.startFailed("Screen sharing could not start. Check macOS Screen & System Audio Recording permissions and try again.", error)
                    }
                    return
                }
                self.startedAt = self.now
                if self.paused { self.recover() } // resume starts it again
                else if self.ready { self.restored() }
                else { self.becameReady() }
            }
        }
    }

    private func startFailed(_ message: String, _ error: Error? = nil) {
        if ready { recover(after: error) } else { finish(message) }
    }

    /// The call goes on when macOS stops a stream, so start the same selection again.
    private func recover(after error: Error? = nil) {
        let old = stream
        stream = nil
        old?.stopCapture(completionHandler: nil)
        deadline?.cancel()
        latest = nil
        clearFrame()
        guard !paused, !picking else { return }
        let declined = (error as NSError?)?.code == SCStreamError.Code.userDeclined.rawValue
        guard attempts < 8, !declined, !closed else { windowLost("Screen sharing stopped."); return }
        attempts += 1
        if attempts > 1, !warned {
            warned = true
            emit(["type": "warning", "audio": false, "text": "Screen sharing was interrupted. Reconnecting…"])
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + min(10, 0.25 * pow(2, Double(attempts)))) { [weak self] in
            guard let self, !self.stopped, !self.paused, !self.picking, !self.closed, self.stream == nil,
                  let filter = self.selectedFilter else { return }
            self.startScreen(filter)
        }
    }

    /// Keep the session and any sound the meeting app still sends. Resume offers
    /// the macOS picker again, because a new window is a new choice for the user.
    private func windowLost(_ reason: String) {
        closed = true
        warned = true
        latest = nil
        clearFrame()
        var event: [String: Any] = ["type": "warning", "text": reason + " Pause and resume to choose the meeting window, or end the session."]
        if stream == nil { event["audio"] = false }
        emit(event)
        waitForWindow()
    }

    private func waitForWindow() {
        grace?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self, self.closed else { return }
            if self.paused || self.picking || self.now - self.lastSound < 600 { self.waitForWindow() }
            else { self.finish("The shared window stayed closed, so Thinkly stopped listening.") }
        }
        grace = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 600, execute: item)
    }

    /// A second "ready" clears the interruption and turns the audio status back on.
    private func restored() {
        closed = false
        grace?.cancel()
        guard warned, !paused else { return }
        warned = false
        announce()
    }

    private func announce() {
        emit(["type": "ready", "audio": canListen, "screen": stream != nil || rehearsal?.window == false])
        if let warning = audioWarning { emit(["type": "warning", "text": warning, "audio": false]) }
    }

    /// macOS lists the processes behind a window's sound when it applies a filter,
    /// and skips a filter that equals the current one. The menu bar flag has no
    /// effect on a single window, but it makes the copy different.
    private func refreshFilter() {
        guard canRefresh, !closed, let stream, let filter = selectedFilter, filter.style == .window,
              filter.responds(to: NSSelectorFromString("copyWithZone:")),
              let copy = filter.copy() as? SCContentFilter else { return }
        copy.includeMenuBar.toggle()
        canRefresh = false // stays off if macOS refuses it
        stream.updateContentFilter(copy) { [weak self] error in
            DispatchQueue.main.async {
                guard let self, error == nil, self.stream === stream else { return }
                self.selectedFilter = copy
                self.canRefresh = true
            }
        }
    }

    private func retryWithoutAudio(_ filter: SCContentFilter) {
        clearFrame()
        recognizer = nil
        modern = nil
        installing = false
        audioWarning = "Mac system audio is unavailable. Screen sharing is still on. Try visible Zoom captions."
        startScreen(filter)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.stream === stream else { return }
            // An audio startup failure can arrive here before startCapture's
            // completion callback. Retry only the same user-selected source.
            if !self.ready, let filter = self.selectedFilter, self.configuration?.capturesAudio == true,
               (error as NSError).code == SCStreamError.Code.failedToStartAudioCapture.rawValue {
                self.retryWithoutAudio(filter)
                return
            }
            guard self.ready else { self.finish("Screen sharing stopped before it could start."); return }
            // "Stop Sharing" in the menu bar is the user's own decision.
            if (error as NSError).code == SCStreamError.Code.userStopped.rawValue { self.finish(); return }
            if self.now - self.startedAt > 30 { self.attempts = 0 }
            self.recover(after: error)
        }
    }

    func streamDidBecomeInactive(_ stream: SCStream) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.stream === stream else { return }
            if self.ready { self.windowLost("The shared window closed.") }
            else { self.finish("The shared window closed before sharing could start.") }
        }
    }

    func streamDidBecomeActive(_ stream: SCStream) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.stream === stream, self.closed else { return }
            self.restored()
        }
    }

    // Only practice mode requests the microphone. Shared audio never falls
    // back to ambient recording, even if the meeting source becomes silent.
    private func requestMicrophone() {
        AVCaptureDevice.requestAccess(for: .audio) { [weak self] allowed in
            DispatchQueue.main.async {
                guard let self, !self.stopped else { return }
                guard allowed else {
                    self.finish("Allow Thinkly in System Settings → Privacy & Security → Microphone.")
                    return
                }
                guard let mic = AVCaptureDevice.default(for: .audio),
                      let input = try? AVCaptureDeviceInput(device: mic) else {
                    self.finish("No microphone is available.")
                    return
                }
                let session = AVCaptureSession()
                let output = AVCaptureAudioDataOutput()
                output.audioSettings = [
                    AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16_000,
                    AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16,
                    AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false
                ]
                guard session.canAddInput(input) else { self.finish("Could not open the microphone."); return }
                session.addInput(input)
                guard session.canAddOutput(output) else { self.finish("Could not read the microphone."); return }
                session.addOutput(output)
                output.setSampleBufferDelegate(self, queue: .main)
                self.microphone = session
                self.micObserver = NotificationCenter.default.addObserver(
                    forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: .main
                ) { [weak self] _ in self?.finish("The microphone stopped. Reconnect it and try again.") }
                self.runMicrophone(session)
            }
        }
    }

    private func runMicrophone(_ mic: AVCaptureSession) {
        micQueue.async { [weak self] in
            mic.startRunning()
            DispatchQueue.main.async {
                guard let self, !self.stopped, !self.paused else { return }
                if !mic.isRunning { self.finish("The microphone could not start.") }
                else if !self.ready { self.becameReady() }
            }
        }
    }

    private func becameReady() {
        ready = true
        announce()
        if let url = firstFrame { emit(["type": "frame", "url": url]); firstFrame = nil }
        if installing {
            emit(["type": "warning", "text": "Preparing the speech model for this language. Listening starts when it is ready."])
        }
        startAudio()
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard !stopped, stream === self.stream else { return }
        if type == .screen { encodeFrame(buffer) }
        else if type == .audio, !paused { appendAudio(buffer) }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput buffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard !stopped, !paused, source == .mic else { return }
        appendAudio(buffer)
    }

    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

    private func startAudio() {
        guard canListen else { return }
        audio = CaptureAudio(start: now)
        lastSound = now
        silenceWarned = false
        retryAfter = 0
        let timer = DispatchSource.makeTimerSource(queue: .main)
        timer.schedule(deadline: .now() + 0.2, repeating: 0.2, leeway: .milliseconds(30))
        timer.setEventHandler { [weak self] in self?.checkAudio() }
        audioTimer = timer
        timer.resume()
        listenModern()
    }

    private func listenModern() {
        guard #available(macOS 26.0, *), let modern, engine == nil, !stopped, !paused else { return }
        engine = LocalTranscriber(locale: modern.locale, format: modern.format) { [weak self] event in
            guard let self, !self.stopped, !self.paused else { return }
            switch event {
            case .interim(let text): self.emit(["type": "interim", "text": text])
            case .final(let text): self.emit(["type": "final", "text": text])
            case .failed: self.engineFailed()
            }
        }
    }

    // Keep trying: one bad stretch must not leave the rest of a call deaf.
    private func engineFailed() {
        engine = nil
        let time = now
        engineFailures = engineFailures.filter { time - $0 < 60 } + [time]
        if engineFailures.count == 4 {
            emit(["type": "warning", "text": "Transcription keeps stopping. Still retrying. Visible captions can cover the gap."])
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + min(5, 0.2 * Double(engineFailures.count))) { [weak self] in
            self?.listenModern()
        }
    }

    private func checkAudio() {
        guard !stopped, !paused, canListen else { return }
        let time = now
        let quiet = audio.warnIfSilent(at: time)
        if source == .tab { checkMeetingSound(at: time, quiet: quiet) }
        else if quiet {
            emit(["type": "warning", "text": "No microphone sound detected. Check the input device and mute setting."])
        }
        if #available(macOS 26.0, *), let engine = engine as? LocalTranscriber {
            engine.settle(at: time)
            return
        }
        if let request {
            switch speech.tick(at: time, active: audio.recentlyActive(at: time)) {
            case .wait: break
            case .drain: request.endAudio()
            case .commit: commit(speech.id) // timed out waiting for a corrected final
            }
        } else if nextRequest != nil, time >= retryAfter {
            listen()
        }
    }

    /// A muted interviewer and a missing audio route both look like digital
    /// silence. Repair the route first, and warn only after a long time.
    private func checkMeetingSound(at time: TimeInterval, quiet: Bool) {
        guard !closed, stream != nil, time - lastSound > 5 else { return }
        if quiet && !heard { refreshFilter() }
        else if time >= nextProcessCheck {
            nextProcessCheck = time + 2
            let current = CaptureAudio.processes()
            if !current.isSubset(of: processes) { refreshFilter() }
            processes = current
        }
        guard !silenceWarned, time - lastSound >= (heard ? 300 : 30) else { return }
        silenceWarned = true
        emit(["type": "warning", "text": heard
            ? "No meeting sound for 5 minutes. If someone is speaking, check Zoom audio or use visible captions."
            : "No meeting sound yet. If someone is speaking, check Zoom audio or share the whole display."])
    }

    private func appendAudio(_ buffer: CMSampleBuffer) {
        guard ready, canListen, let level = CaptureAudio.level(buffer) else { return }
        let time = now
        let audible = level > 0.001
        if audible { audio.signal(at: time) }
        if level > 0 {
            lastSound = time
            heard = true
            silenceWarned = false
        }
        if #available(macOS 26.0, *), modern != nil {
            (engine as? LocalTranscriber)?.append(buffer)
            return
        }
        guard let service = recognizer else { return }
        switch speech.route(open: request != nil, waiting: nextRequest != nil, audible: audible) {
        case .current: request?.appendAudioSampleBuffer(buffer)
        case .next:
            let input = nextRequest ?? makeRequest(service)
            nextRequest = input
            input.appendAudioSampleBuffer(buffer)
            if !speech.draining, time >= retryAfter { listen() }
        case .drop: break
        }
    }

    private func makeRequest(_ service: SFSpeechRecognizer) -> SFSpeechAudioBufferRecognitionRequest {
        let input = SFSpeechAudioBufferRecognitionRequest()
        input.requiresOnDeviceRecognition = onDeviceOnly || service.supportsOnDeviceRecognition
        input.shouldReportPartialResults = true
        input.addsPunctuation = true
        return input
    }

    private func listen() {
        guard let service = recognizer, let input = nextRequest, !stopped, !paused else { return }
        let id = speech.begin(at: now)
        request = input
        nextRequest = nil
        task = service.recognitionTask(with: input) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, !self.stopped, !self.paused, id == self.speech.id else { return }
                if let result {
                    if let text = self.speech.update(result.bestTranscription.formattedString, at: self.now) {
                        self.failures = 0
                        self.emit(["type": "interim", "text": text])
                    }
                    if result.isFinal { self.commit(id); return }
                }
                if let error { self.speechFailed(error) }
            }
        }
    }

    private func commit(_ id: Int) {
        guard speech.id == id, !stopped, !paused else { return }
        let text = endRequest()
        if !text.isEmpty { emit(["type": "final", "text": text]) }
        listen()
    }

    private func speechFailed(_ error: Error) {
        let draining = speech.draining
        let text = endRequest()
        if !text.isEmpty { emit(["type": "final", "text": text]) }
        let failure = error as NSError
        // Apple refuses on-device requests while Siri and Dictation are both off.
        if failure.domain == "kLSRErrorDomain", failure.code == 201 {
            if failures == 0 {
                emit(["type": "warning", "text": "Turn on Dictation in System Settings → Keyboard so this Mac can transcribe. Thinkly keeps retrying."])
            }
            failures = 1
            retryAfter = now + 3
            return
        }
        // A quiet input ends some Apple recognition tasks with "no speech".
        if failure.code != 1110 && text.isEmpty && !draining { failures += 1 }
        if failures == 4 {
            emit(["type": "warning", "text": "Apple speech recognition keeps stopping. Still retrying. Visible captions can cover the gap."])
        }
        retryAfter = now + min(5, 0.3 * Double(failures + 1))
    }

    /// Speech cannot work in this session. Leave a shared meeting visible.
    private func speechStopped(_ reason: String) {
        recognizer = nil
        modern = nil
        cancelSpeech()
        if source == .mic { finish(reason); return }
        if let configuration {
            configuration.capturesAudio = false
            stream?.updateConfiguration(configuration, completionHandler: nil)
        }
        let warning = reason + " Screen sharing is still on."
        audioWarning = warning
        if ready { emit(["type": "warning", "audio": false, "text": warning]) }
    }

    private func cancelSpeech() {
        audioTimer?.cancel()
        audioTimer = nil
        if #available(macOS 26.0, *) { (engine as? LocalTranscriber)?.cancel() }
        engine = nil
        nextRequest?.endAudio()
        nextRequest = nil
        endRequest()
    }

    private func unfinishedText() -> String {
        if #available(macOS 26.0, *), let engine = engine as? LocalTranscriber { return engine.partial }
        return endRequest()
    }

    @discardableResult
    private func endRequest() -> String {
        if !speech.draining { request?.endAudio() }
        request = nil
        task?.cancel()
        task = nil
        return speech.end()
    }

    private func encodeFrame(_ sample: CMSampleBuffer) {
        guard sample.isValid,
              let info = (CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false)
                as? [[SCStreamFrameInfo: Any]])?.first else {
            latest = nil
            clearFrame()
            return
        }
        let status = (info[.status] as? Int).flatMap(SCFrameStatus.init(rawValue:))
        let image = sample.dataReadiness == .ready ? sample.imageBuffer : nil
        let displayTime = (info[.displayTime] as? NSNumber)?.uint64Value
        let action = CaptureFrame.action(status: status, validImage: image != nil, displayedAt: displayTime,
                                         resumedAt: resumedAt)
        switch action {
        case .keep:
            // In particular, a delayed pre-resume callback must not replace
            // the still image that showStillFrame() may use a second later.
            return
        case .clear:
            latest = nil
            clearFrame()
        case .encode:
            latest = image
            if !paused, let image { encode(image) }
        }
    }

    private func clearFrame() {
        frameID += 1
        firstFrame = nil
        queuedFrame = nil
        if hasFrame && ready && !paused && !stopped { emit(["type": "frame", "url": ""]) }
        hasFrame = false
    }

    private func encode(_ source: CVPixelBuffer) {
        // ScreenCaptureKit already limits cadence. Dropping the last change
        // before an idle slide leaves the previous slide on screen indefinitely.
        if encoding { queuedFrame = source; return }
        encoding = true
        let id = frameID
        frames.async { [weak self] in
            guard let self else { return }
            let url = autoreleasepool { CaptureFrame.jpeg(source) }
            DispatchQueue.main.async {
                self.encoding = false
                guard !self.stopped, !self.paused else { return }
                if self.frameID == id {
                    if let url {
                        self.hasFrame = true
                        if self.ready { self.emit(["type": "frame", "url": url]) }
                        else { self.firstFrame = url }
                    } else if self.queuedFrame == nil {
                        self.clearFrame()
                    }
                }
                if let next = self.queuedFrame {
                    self.queuedFrame = nil
                    self.encode(next)
                }
            }
        }
    }

    func pause() {
        guard ready, !stopped, !paused else { return }
        paused = true
        clearFrame()
        cancelSpeech()
        // Keep the selection and latest pixel buffer for a static slide.
        // No frames reach WebKit while paused. Suspend the audio source too.
        if let configuration, configuration.capturesAudio {
            configuration.capturesAudio = false
            stream?.updateConfiguration(configuration, completionHandler: nil)
        }
        if let microphone { micQueue.async { microphone.stopRunning() } }
    }

    func resume() {
        guard ready, !stopped, paused else { return }
        paused = false
        attempts = 0
        if let stream, let configuration {
            let generation = mach_absolute_time()
            resumedAt = generation
            configuration.capturesAudio = canListen && source == .tab
            stream.updateConfiguration(configuration) { [weak self] error in
                DispatchQueue.main.async {
                    guard let self, !self.stopped, !self.paused, generation == self.resumedAt,
                          self.stream === stream else { return }
                    if let error { self.recover(after: error) }
                    else if !self.closed { self.restored() }
                }
            }
            showStillFrame(generation)
        } else if selectedFilter != nil, !closed {
            recover()
        }
        if closed { pickScreen() }
        if let microphone { runMicrophone(microphone) }
        startAudio()
    }

    /// macOS sends nothing new for a still slide. Once a pending change would have
    /// arrived, the newest frame is what the source shows now.
    private func showStillFrame(_ generation: UInt64) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self, !self.stopped, !self.paused, generation == self.resumedAt, !self.hasFrame else { return }
            if let latest = self.latest { self.encode(latest) } else { self.refreshFilter() }
        }
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        deadline?.cancel()
        grace?.cancel()
        latest = nil
        rehearsal?.end()
        picking = false
        clearFrame()
        cancelSpeech()
        recognizer = nil
        modern = nil
        installing = false
        if ownsPicker {
            let picker = SCContentSharingPicker.shared
            picker.remove(self)
            picker.isActive = false
            ownsPicker = false
        }
        if let micObserver { NotificationCenter.default.removeObserver(micObserver) }
        if let microphone { micQueue.async { microphone.stopRunning() } }
        microphone = nil
        stream?.stopCapture(completionHandler: nil)
        stream = nil
        configuration = nil
        selectedFilter = nil
    }

    private func finish(_ message: String? = nil) {
        guard !stopped else { return }
        if ready, !paused {
            let text = unfinishedText()
            if !text.isEmpty { emit(["type": "final", "text": text]) }
        }
        stop()
        if ready {
            if let message { emit(["type": "warning", "text": message]) }
            emit(["type": "ended"])
        } else {
            emit(["type": "error", "text": message ?? "Capture ended before it started."])
        }
    }
}

private extension CaptureSession {
    // Invoked only by --test-speech, before the app starts. Feed an installed
    // system voice into the same PCM -> Speech -> final path as meeting audio.
    // Never call start(), open a device, request permission or use cloud speech.
    static func testSpeech() -> Int32 {
        var modern: (locale: Locale, format: AVAudioFormat)?
        var service: SFSpeechRecognizer?
        if #available(macOS 26.0, *) {
            var checked = false
            Task { @MainActor in
                if let locale = await LocalTranscriber.locale(for: "en-US"), await LocalTranscriber.installed(locale),
                   let format = await LocalTranscriber.format(for: locale) { modern = (locale: locale, format: format) }
                checked = true
            }
            let deadline = ProcessInfo.processInfo.systemUptime + 10
            while !checked && ProcessInfo.processInfo.systemUptime < deadline {
                RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.05))
            }
            guard checked else {
                print("SKIP speech test: on-device model lookup timed out.")
                return 2
            }
        }
        if modern == nil {
            guard SFSpeechRecognizer.authorizationStatus() == .authorized,
                  let legacy = SFSpeechRecognizer(locale: Locale(identifier: "en-US")),
                  legacy.isAvailable, legacy.supportsOnDeviceRecognition else {
                print("SKIP speech test: no on-device US English model, or no Speech Recognition permission.")
                return 2
            }
            service = legacy
        }
        guard let voice = AVSpeechSynthesisVoice.speechVoices().first(where: {
            $0.language == "en-US" && $0.identifier.hasPrefix("com.apple.voice.compact.")
        }) else {
            print("SKIP speech test: no local US English system voice is installed.")
            return 2
        }
        var final: String?
        var failure: String?
        let session = CaptureSession(.tab, language: "en-US") { event in
            switch event["type"] as? String {
            case "final": final = event["text"] as? String
            case "warning", "error": failure = event["text"] as? String
            default: break
            }
        }
        session.recognizer = service
        session.modern = modern
        session.onDeviceOnly = true
        session.becameReady()
        defer { session.stop() }
        let synthesizer = AVSpeechSynthesizer()
        let phrase = AVSpeechUtterance(string: "Can you explain how binary search works?")
        phrase.voice = voice
        var offset = CMTime.zero
        let started = session.now
        synthesizer.write(phrase) { buffer in
            guard let pcm = buffer as? AVAudioPCMBuffer, pcm.frameLength > 0 else { return }
            do {
                let sample = try CaptureAudio.syntheticSample(pcm, at: offset)
                DispatchQueue.main.asyncAfter(deadline: .now() + offset.seconds) {
                    if !session.stopped { session.appendAudio(sample) }
                }
                offset = offset + sample.duration
            } catch {
                DispatchQueue.main.async { failure = "Could not prepare synthetic audio." }
            }
        }
        withExtendedLifetime(synthesizer) {
            while final == nil, failure == nil, session.now - started < 16 {
                RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.05))
            }
        }
        if let final, final.localizedCaseInsensitiveContains("binary search") {
            print("PASS on-device speech test in \(String(format: "%.2f", session.now - started))s: \(final)")
            return 0
        }
        let reason = failure ?? final.map { "Unexpected transcription: " + $0 } ?? "No final within 16 seconds."
        print("FAIL on-device speech test: " + reason)
        return 1
    }
}
