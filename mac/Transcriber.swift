import AVFoundation
import Foundation
import Speech

/// macOS 26 transcribes on this Mac without Siri, Dictation or a speech
/// permission, adds punctuation and has no one-minute task limit. The older
/// SFSpeechRecognizer path in Capture.swift remains for earlier systems and for
/// languages this model does not cover.
@available(macOS 26.0, *)
final class LocalTranscriber {
    enum Event { case interim(String), final(String), failed }

    private let analyzer: SpeechAnalyzer
    private let format: AVAudioFormat
    private let input: AsyncStream<AnalyzerInput>.Continuation
    private var converter: AVAudioConverter?
    private var jobs: [Task<Void, Never>] = []
    private var closed = false
    private(set) var partial = ""
    private var changed: TimeInterval = 0
    private var flushing = false
    private let onEvent: (Event) -> Void

    /// The model's own locale for a spoken language, or nil if unsupported.
    static func locale(for language: String) async -> Locale? {
        guard SpeechTranscriber.isAvailable else { return nil }
        return await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: language))
    }

    static func installed(_ locale: Locale) async -> Bool {
        let wanted = locale.identifier(.bcp47)
        return await SpeechTranscriber.installedLocales.contains { $0.identifier(.bcp47) == wanted }
    }

    /// Fetch Apple's language model once. Only called for a language the user chose.
    static func install(_ locale: Locale) async throws {
        let request = try await AssetInventory.assetInstallationRequest(supporting: [module(locale)])
        try await request?.downloadAndInstall()
    }

    private static func module(_ locale: Locale) -> SpeechTranscriber {
        SpeechTranscriber(locale: locale, transcriptionOptions: [],
                          reportingOptions: [.volatileResults, .fastResults], attributeOptions: [])
    }

    /// Create on the main queue. Audio may be appended at once: it is queued
    /// until the model is ready, so the first words of a question survive.
    init(locale: Locale, format: AVAudioFormat, onEvent: @escaping (Event) -> Void) {
        let module = Self.module(locale)
        let analyzer = SpeechAnalyzer(modules: [module],
                                      options: .init(priority: .userInitiated, modelRetention: .processLifetime))
        let (stream, input) = AsyncStream<AnalyzerInput>.makeStream()
        self.analyzer = analyzer
        self.format = format
        self.input = input
        self.onEvent = onEvent
        jobs.append(Task { [weak self] in
            do {
                for try await result in module.results {
                    let text = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
                    let final = result.isFinal
                    await MainActor.run { [weak self] in self?.receive(text, final: final) }
                }
                await MainActor.run { [weak self] in self?.fail() }
            } catch {
                await MainActor.run { [weak self] in self?.fail() }
            }
        })
        jobs.append(Task { [weak self] in
            do { try await analyzer.start(inputSequence: stream) }
            catch { await MainActor.run { [weak self] in self?.fail() } }
        })
    }

    static func format(for locale: Locale) async -> AVAudioFormat? {
        await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module(locale)])
    }

    private func receive(_ text: String, final: Bool) {
        guard !closed else { return }
        if final {
            partial = ""
            flushing = false
            if !text.isEmpty { onEvent(.final(text)) }
        } else if text != partial {
            partial = text
            changed = ProcessInfo.processInfo.systemUptime
            onEvent(.interim(text))
        }
    }

    private func fail() {
        guard !closed else { return }
        let text = partial
        cancel()
        if !text.isEmpty { onEvent(.final(text)) }
        onEvent(.failed)
    }

    /// The model normally finalizes about a second after speech ends. Ask for
    /// the result if background noise, or a source that stops sending samples
    /// in silence, would otherwise leave a finished question pending.
    func settle(at time: TimeInterval) {
        guard !closed, !flushing, !partial.isEmpty else { return }
        let ended = partial.last.map { "?!。？！.".contains($0) } ?? false
        guard time - changed >= (ended ? 1.3 : 2.0) else { return }
        flushing = true
        let analyzer = analyzer
        Task { [weak self] in
            try? await analyzer.finalize(through: nil)
            await MainActor.run { [weak self] in self?.flushing = false }
        }
    }

    func append(_ sample: CMSampleBuffer) {
        guard !closed, let pcm = convert(sample) else { return }
        input.yield(AnalyzerInput(buffer: pcm))
    }

    private func convert(_ sample: CMSampleBuffer) -> AVAudioPCMBuffer? {
        guard let description = sample.formatDescription else { return nil }
        let source = AVAudioFormat(cmAudioFormatDescription: description)
        if converter?.inputFormat != source { converter = AVAudioConverter(from: source, to: format) }
        guard let converter else { return nil }
        return try? sample.withAudioBufferList { list, _ -> AVAudioPCMBuffer? in
            guard let buffer = AVAudioPCMBuffer(pcmFormat: source, bufferListNoCopy: list.unsafePointer) else { return nil }
            buffer.frameLength = AVAudioFrameCount(sample.numSamples)
            let capacity = AVAudioFrameCount((Double(buffer.frameLength) * format.sampleRate / source.sampleRate).rounded(.up)) + 32
            guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
            var used = false
            var error: NSError?
            converter.convert(to: output, error: &error) { _, status in
                status.pointee = used ? .noDataNow : .haveData
                defer { used = true }
                return used ? nil : buffer
            }
            return error == nil && output.frameLength > 0 ? output : nil
        }
    }

    func cancel() {
        guard !closed else { return }
        closed = true
        input.finish()
        jobs.forEach { $0.cancel() }
        let analyzer = analyzer
        Task { await analyzer.cancelAndFinishNow() }
    }
}
