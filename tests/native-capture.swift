import AVFoundation
import CoreVideo
import ImageIO
import ScreenCaptureKit

// Only synthetic memory buffers and simulated clock values. No recognition
// service, window picker, microphone, or system audio capture is started.
@main
enum NativeCaptureTests {
    static func main() throws {
        try audio()
        speech()
        handoff()
        frames()
    }

    static func audio() throws {
        let format = AVAudioFormat(standardFormatWithSampleRate: 16_000, channels: 1)!
        let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 320)!
        pcm.frameLength = 320
        let data = pcm.floatChannelData![0]
        for i in 0..<320 { data[i] = 0 }
        let silent = try CaptureAudio.syntheticSample(pcm, at: .zero)
        for i in 0..<320 { data[i] = 0.1 * sin(Float(i) * 0.14) }
        let tone = try CaptureAudio.syntheticSample(pcm, at: silent.duration)
        data[319] = .nan
        let invalid = try CaptureAudio.syntheticSample(pcm, at: .zero)
        precondition(CaptureAudio.audible(silent) == false)
        precondition(CaptureAudio.audible(tone) == true)
        precondition(CaptureAudio.audible(invalid) == nil)
        precondition(CaptureAudio.level(silent) == 0)
        precondition(abs(tone.presentationTimeStamp.seconds - 0.02) < 0.00001)
        CMSampleBufferInvalidate(tone)
        precondition(CaptureAudio.audible(tone) == nil)

        let micFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000,
                                      channels: 1, interleaved: true)!
        let mic = AVAudioPCMBuffer(pcmFormat: micFormat, frameCapacity: 160)!
        mic.frameLength = 160
        for i in 0..<160 { mic.int16ChannelData![0][i] = 1 }
        let noise = try CaptureAudio.syntheticSample(mic, at: .zero)
        mic.int16ChannelData![0][159] = .min
        let loud = try CaptureAudio.syntheticSample(mic, at: .zero)
        precondition(CaptureAudio.audible(noise) == false)
        precondition(CaptureAudio.level(noise)! > 0) // a quiet line, not a missing one
        precondition(CaptureAudio.audible(loud) == true)

        var meter = CaptureAudio(start: 0)
        precondition(!meter.warnIfSilent(at: 9.9))
        precondition(meter.warnIfSilent(at: 10))
        precondition(!meter.warnIfSilent(at: 20))
        meter.signal(at: 21)
        precondition(meter.recentlyActive(at: 21.2))
        precondition(!meter.recentlyActive(at: 22))
        precondition(!meter.warnIfSilent(at: 65.9))
        precondition(meter.warnIfSilent(at: 66))
        meter = CaptureAudio(start: 500) // resume
        precondition(!meter.warnIfSilent(at: 501))
        precondition(meter.warnIfSilent(at: 510))
    }

    static func speech() {
        var turn = CaptureSpeech()
        let original = turn.begin(at: 0)
        precondition(turn.update(" How would you ", at: 1) == "How would you")
        precondition(turn.tick(at: 2.4, active: false) == .wait)
        precondition(turn.update("How would you sort this?", at: 2.5) != nil)
        precondition(turn.update("How would you sort this?", at: 3.5) == nil)
        precondition(turn.tick(at: 3.7, active: true) == .wait)
        precondition(turn.tick(at: 3.8, active: false) == .drain)
        precondition(turn.update("How would you sort this list?", at: 4) != nil)
        precondition(turn.end() == "How would you sort this list?")
        precondition(turn.id != original) // a late callback belongs to the old request

        _ = turn.begin(at: 5)
        precondition(turn.update("What is a queue", at: 6) != nil)
        precondition(turn.tick(at: 8, active: false) == .drain)
        precondition(turn.update("", at: 8.1) == nil)
        precondition(turn.tick(at: 8.9, active: false) == .wait)
        precondition(turn.tick(at: 9, active: false) == .commit)
        precondition(turn.end() == "What is a queue")
        precondition(turn.end().isEmpty)

        // Constant line noise must not hold back a finished question.
        _ = turn.begin(at: 10)
        precondition(turn.update("What is a queue?", at: 11) != nil)
        precondition(turn.tick(at: 12.2, active: true) == .wait)
        precondition(turn.tick(at: 12.4, active: true) == .drain)
        _ = turn.end()

        // The text can restart after a pause. Keep the words before it.
        _ = turn.begin(at: 20)
        let start = "Can you walk me through how you would"
        precondition(turn.update(start, at: 21) == start)
        precondition(turn.update("design a", at: 23) == start + " design a")
        precondition(turn.update("design a queue", at: 24) == start + " design a queue")
        precondition(turn.end() == start + " design a queue")

        // A request that heard no words is replaced early, but not mid-sound.
        _ = turn.begin(at: 30)
        precondition(turn.tick(at: 49.9, active: false) == .wait)
        precondition(turn.tick(at: 50, active: true) == .wait)
        precondition(turn.tick(at: 50.2, active: false) == .drain)
        precondition(turn.end().isEmpty)

        // Two hours of simulated turn timers: uninterrupted speech near the
        // one-minute limit, alternating with turns that end in a natural gap.
        // This covers the timing only, not the audio passed between requests.
        for i in 1...120 {
            let time = Double(i * 60)
            let id = turn.begin(at: time)
            let continuous = i.isMultiple(of: 2)
            let question = "How do you solve example \(i)?"
            precondition(turn.update(question, at: time + 51.8) != nil)
            precondition(turn.tick(at: time + 52, active: true) == .wait)
            if continuous {
                precondition(turn.update(question + " Please explain.", at: time + 56.8) != nil)
                precondition(turn.tick(at: time + 57, active: true) == .drain)
            } else {
                precondition(turn.tick(at: time + 52, active: false) == .drain)
            }
            precondition(turn.end().hasPrefix(question))
            precondition(turn.id != id && !turn.draining)
        }
    }

    // Twenty minutes of numbered 20 ms buffers. Every audible one must reach
    // exactly one request, in order, also while the previous turn drains.
    static func handoff() {
        var turn = CaptureSpeech()
        var current: [Int]?, next: [Int]?
        var spoken: [Int] = [], heard: [Int] = []
        var handoffs = 0
        for i in 0..<60_000 {
            let time = Double(i) / 50
            // Long stretches of speech, then short gaps and long silences.
            let audible = i % 7_000 < 6_000 || (i % 7_000 > 6_080 && i % 7_000 < 6_400)
            if audible { spoken.append(i) }
            switch turn.route(open: current != nil, waiting: next != nil, audible: audible) {
            case .current: current!.append(i)
            case .next: next = (next ?? []) + [i]
            case .drop: precondition(!audible && next == nil)
            }
            if audible, current != nil, i % 20 == 0 { _ = turn.update("words so far \(i)", at: time) }
            if i % 10 == 0, current != nil, turn.tick(at: time, active: audible) == .commit {
                heard += current!
                current = nil
                _ = turn.end()
                if next != nil { handoffs += 1 }
            }
            if current == nil, let waiting = next {
                current = waiting
                next = nil
                _ = turn.begin(at: time)
            }
        }
        heard += (current ?? []) + (next ?? [])
        precondition(handoffs > 10 && heard == heard.sorted() && Set(heard).count == heard.count)
        precondition(Set(spoken).isSubset(of: heard))
    }

    static func frames() {
        precondition(CaptureFrame.action(status: .started, validImage: true) == .encode)
        precondition(CaptureFrame.action(status: .complete, validImage: true) == .encode)
        precondition(CaptureFrame.action(status: .idle, validImage: false) == .keep)
        precondition(CaptureFrame.action(status: .complete, validImage: false) == .clear)
        precondition(CaptureFrame.action(status: .complete, validImage: true,
                                         displayedAt: 91, resumedAt: 92) == .keep)
        precondition(CaptureFrame.action(status: .complete, validImage: true,
                                         displayedAt: 93, resumedAt: 92) == .encode)
        for status in [SCFrameStatus.blank, .suspended, .stopped] {
            precondition(CaptureFrame.action(status: status, validImage: true,
                                             displayedAt: 0, resumedAt: 92) == .clear)
        }
        var frame: CVPixelBuffer?
        precondition(CVPixelBufferCreate(nil, 3200, 2000, kCVPixelFormatType_32BGRA, nil, &frame) == 0)
        let image = frame!
        CVPixelBufferLockBaseAddress(image, [])
        memset(CVPixelBufferGetBaseAddress(image)!, 255, CVPixelBufferGetDataSize(image))
        CVPixelBufferUnlockBaseAddress(image, [])
        guard let uri = CaptureFrame.jpeg(image) else { preconditionFailure("JPEG encoding failed") }
        let prefix = "data:image/jpeg;base64,"
        precondition(uri.hasPrefix(prefix + "/9j/") && uri.utf8.count < 1_000_000)
        let data = Data(base64Encoded: String(uri.dropFirst(prefix.count)))!
        let source = CGImageSourceCreateWithData(data as CFData, nil)!
        let result = CGImageSourceCreateImageAtIndex(source, 0, nil)!
        precondition(result.width == 1600 && result.height == 1000)
    }
}
