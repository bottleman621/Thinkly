import AVFoundation
import Foundation
import ScreenCaptureKit

/// Speaks a fictional interviewer into the capture pipeline for --test-call.
/// It replaces only the macOS picker and ScreenCaptureKit delivery: the audio
/// checks, transcriber, web bridge, question detection and answers are real.
/// It never opens a device, a window or the screen, and nothing is played aloud.
///
/// --test-window goes further. tests/practice-call.swift speaks from its own
/// window, and ScreenCaptureKit captures that window's picture and sound. Only
/// the click in the macOS picker is replaced.
final class Rehearsal {
    static let turns: [[String]] = [
        ["Hi, thanks for making the time today. I read through your resume and I'm excited to chat."],
        ["So to start off, tell me a little bit about yourself and what brought you here."],
        ["Let's say you have two deadlines on the same day.", "How would you prioritize them?"],
        ["What are the project name and completion percentage on this slide?"],
        ["What is the launch date?"],
        ["And how would you explain that to someone who isn't technical?"]
    ]
    private lazy var voice = AVSpeechSynthesizer()
    private var clips: [[Float]] = []
    private var rate = 22_050.0
    private var queue: [Float] = []
    private var finished: (() -> Void)?
    private var timer: DispatchSourceTimer?
    private var sent = 0.0
    private var started = 0.0

    let window = CommandLine.arguments.contains("--test-window")
    private let meeting = Process()
    private let orders = Pipe()

    func prepare(_ done: @escaping (Bool) -> Void) {
        if window { openMeeting(done) } else { render(0, done) }
    }

    private func openMeeting(_ done: @escaping (Bool) -> Void) {
        guard let path = ProcessInfo.processInfo.environment["THINKLY_PRACTICE"] else { done(false); return }
        let output = Pipe()
        meeting.executableURL = URL(fileURLWithPath: path)
        meeting.arguments = ["--driven"]
        meeting.standardInput = orders
        meeting.standardOutput = output
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let text = String(decoding: handle.availableData, as: UTF8.self)
            if text.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async {
                if text.contains("ready") { done(true) }
                if text.contains("done"), let finished = self?.finished { self?.finished = nil; finished() }
            }
        }
        do { try meeting.run() } catch { done(false) }
    }

    /// Find the practice window by its process. No other window is ever used.
    func pick(_ done: @escaping (SCContentFilter?) -> Void) {
        Task { @MainActor in
            for _ in 0..<20 {
                let content = try? await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
                if let found = content?.windows.first(where: {
                    $0.owningApplication?.processID == meeting.processIdentifier && $0.title == "Thinkly practice meeting"
                }) { done(SCContentFilter(desktopIndependentWindow: found)); return }
                try? await Task.sleep(nanoseconds: 200_000_000)
            }
            done(nil)
        }
    }

    private func render(_ index: Int, _ done: @escaping (Bool) -> Void) {
        guard index < Self.turns.count else { done(true); return }
        var samples: [Float] = []
        func part(_ n: Int) {
            guard n < Self.turns[index].count else {
                clips.append(samples)
                render(index + 1, done)
                return
            }
            // A thinking pause long enough to end the recognizer's sentence.
            if n > 0 { samples += [Float](repeating: 0, count: Int(rate * 1.3)) }
            let phrase = AVSpeechUtterance(string: Self.turns[index][n])
            phrase.voice = AVSpeechSynthesisVoice(language: "en-US")
            var ended = false
            voice.write(phrase) { [weak self] buffer in
                var chunk: [Float] = []
                var sampleRate = 0.0
                if let pcm = buffer as? AVAudioPCMBuffer, pcm.frameLength > 0 {
                    sampleRate = pcm.format.sampleRate
                    let count = Int(pcm.frameLength)
                    if let data = pcm.floatChannelData?[0] { chunk = Array(UnsafeBufferPointer(start: data, count: count)) }
                    else if let data = pcm.int16ChannelData?[0] { chunk = (0..<count).map { Float(data[$0]) / 32_768 } }
                }
                DispatchQueue.main.async {
                    guard let self, !ended else { return }
                    if chunk.isEmpty {
                        ended = true
                        if samples.isEmpty { done(false) } else { part(n + 1) }
                    } else {
                        self.rate = sampleRate
                        samples += chunk
                    }
                }
            }
        }
        part(0)
    }

    /// Deliver samples in real time, with silence between turns like a quiet call.
    func begin(_ receive: @escaping (CMSampleBuffer) -> Void) {
        let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false)!
        let size = Int(rate / 20)
        started = ProcessInfo.processInfo.systemUptime
        sent = 0
        let timer = DispatchSource.makeTimerSource(queue: .main)
        timer.schedule(deadline: .now(), repeating: 0.02)
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            while self.sent < ProcessInfo.processInfo.systemUptime - self.started {
                let chunk = Array(self.queue.prefix(size))
                self.queue.removeFirst(chunk.count)
                let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(size))!
                buffer.frameLength = AVAudioFrameCount(size)
                for i in 0..<size { buffer.floatChannelData![0][i] = i < chunk.count ? chunk[i] : 0 }
                let time = CMTime(seconds: self.sent, preferredTimescale: 48_000)
                if let sample = try? CaptureAudio.syntheticSample(buffer, at: time) { receive(sample) }
                self.sent += Double(size) / self.rate
                if self.queue.isEmpty, let finished = self.finished { self.finished = nil; finished() }
            }
        }
        self.timer = timer
        timer.resume()
    }

    func say(_ index: Int, finished: @escaping () -> Void) {
        if window {
            self.finished = finished
            orders.fileHandleForWriting.write(Data("\(index)\n".utf8))
            return
        }
        guard clips.indices.contains(index) else { return }
        queue = clips[index]
        self.finished = finished
    }

    func end() {
        timer?.cancel()
        timer = nil
    }

    func closeMeeting() { if meeting.isRunning { meeting.terminate() } }

    var script: String { (window ? "window.realSlide = true;" : "") + Self.script }

    // Drives the real interface the way a user would and times each reply from
    // the moment the voice stops. Every answer comes from the real provider.
    static let script = #"""
        (() => {
          const get = s => document.querySelector(s)
          const sleep = ms => new Promise(r => setTimeout(r, ms))
          const post = (op, more = {}) => window.webkit.messageHandlers.thinkly.postMessage({op, ...more})
          const emit = detail => window.dispatchEvent(new CustomEvent('thinkly-capture', {detail}))
          const sent = []
          const real = window.fetch.bind(window)
          window.fetch = (url, init) => {
            if (url === '/api/answer') sent.push(JSON.parse(init.body))
            return real(url, init)
          }
          async function until(test, timeout) {
            const start = performance.now()
            while (performance.now() - start < timeout) {
              const value = test()
              if (value) return value
              await sleep(25)
            }
          }
          const say = index => new Promise(done => {
            window.addEventListener('thinkly-rehearsal', done, {once: true})
            post('rehearse', {index})
          })
          const want = [null, /about yourself/i, /priorit/i, /slide/i, null, /explain/i]
          window.addEventListener('thinkly-test', async () => {
            const turns = []
            try {
              const {providers} = await (await real('/api/status', {headers: {'x-thinkly': '1'}})).json()
              if (!providers.find(p => p.id === 'codex')?.available) throw Error('ChatGPT is not signed in')
              ;(await until(() => get('.startNow'), 5000)).click()
              await until(() => get('form.setup .fine')?.textContent.includes('ChatGPT'), 5000)
              get('form.setup').requestSubmit()
              if (!await until(() => get('.dock .end'), 15000)) throw Error('Session did not start')
              if (!window.realSlide) {
                const slide = Object.assign(document.createElement('canvas'), {width: 960, height: 360})
                const c = slide.getContext('2d')
                c.fillStyle = '#fff'; c.fillRect(0, 0, 960, 360)
                c.fillStyle = '#142138'; c.font = 'bold 64px sans-serif'
                c.fillText('Project LANTERN', 50, 135); c.fillText('Completion: 87%', 50, 250)
                emit({type: 'frame', url: slide.toDataURL('image/jpeg', .94)})
              }
              await sleep(window.realSlide ? 2000 : 600)
              for (const [index, pattern] of want.entries()) {
                const before = sent.length
                const shown = get('.response h3')?.textContent
                const paused = index === 4
                if (paused) get('.dock .pause').click()
                await say(index)
                const end = performance.now()
                if (!pattern) {
                  await sleep(paused ? 1200 : 5000)
                  turns.push({index, asked: sent.slice(before).map(p => p.question),
                    ok: get('.response h3')?.textContent === shown && sent.length === before})
                  if (paused) { get('.dock .pause').click(); await sleep(400) }
                  continue
                }
                let first
                const done = await until(() => {
                  const title = get('.response h3')?.textContent || ''
                  if (sent.length === before || !pattern.test(title) || title !== sent.at(-1).question) return
                  if (get('.response .prose')?.innerText.trim()) first ??= performance.now() - end
                  return get('.response .trace')
                }, 20000)
                const answer = get('.response .prose')?.innerText || ''
                turns.push({index, asked: sent.slice(before).map(p => p.question),
                  first: first ? Math.round(first) : null, heard: sent.at(-1)?.transcript.slice(-160) || '', done: Math.round(performance.now() - end), answer: answer.slice(0, 160),
                  ok: !!done && done.textContent.includes('ChatGPT') && !get('.response .warning') &&
                    (index !== 2 || /two deadlines/i.test(sent.at(-1).transcript)) &&
                    (index !== 3 || (/lantern/i.test(answer) && /87|eighty/i.test(answer)))})
              }
              get('.dock .end').click()
              await sleep(300)
            } catch (error) { turns.push({ok: false, error: String(error.message || error)}) }
            const saved = JSON.parse(localStorage.getItem('thinkly.history') || '[]')[0]
            post('test-result', {turns, lines: saved?.lines.map(l => l.text) || []})
          }, {once: true})
        })()
        """#
}
