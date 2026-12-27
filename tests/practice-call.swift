import AppKit
@preconcurrency import AVFoundation

/// A pretend meeting: one window with a slide and an interviewer who speaks.
/// Pick its window in Thinkly to practice alone, or let --test-window drive it.
///   practice-call            asks a question every 25 seconds
///   practice-call --driven   speaks line N when it reads "N" on standard input
let title = "Thinkly practice meeting"
let lines: [[String]] = [
    ["Hi, thanks for making the time today. I read through your resume and I'm excited to chat."],
    ["So to start off, tell me a little bit about yourself and what brought you here."],
    ["Let's say you have two deadlines on the same day.", "How would you prioritize them?"],
    ["What are the project name and completion percentage on this slide?"],
    ["What is the launch date?"],
    ["And how would you explain that to someone who isn't technical?"]
]
let driven = CommandLine.arguments.contains("--driven")

final class Slide: NSView {
    override func draw(_ dirtyRect: NSRect) {
        NSColor.white.setFill()
        bounds.fill()
        func text(_ value: String, _ size: CGFloat, _ y: CGFloat) {
            value.draw(at: NSPoint(x: 48, y: y), withAttributes: [
                .font: NSFont.boldSystemFont(ofSize: size), .foregroundColor: NSColor(red: 0.08, green: 0.13, blue: 0.22, alpha: 1)
            ])
        }
        text("Project LANTERN", 52, 230)
        text("Completion: 87%", 52, 140)
        text("Practice interviewer · fictional data", 18, 40)
    }
}

@MainActor final class Meeting: NSObject, NSApplicationDelegate, AVSpeechSynthesizerDelegate {
    private let voice = AVSpeechSynthesizer()
    private var window: NSWindow!
    private var index = 0
    private var left = 0

    func applicationDidFinishLaunching(_ notification: Notification) {
        voice.delegate = self
        window = NSWindow(contentRect: NSRect(x: 80, y: 80, width: 760, height: 340),
            styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = title
        window.contentView = Slide()
        if driven {
            // Stay behind the user's windows. Capture does not need it in front.
            window.orderBack(nil)
            Thread.detachNewThread { [weak self] in
                while let line = readLine() {
                    if let index = Int(line) { DispatchQueue.main.async { self?.say(index) } }
                }
                DispatchQueue.main.async { NSApp.terminate(nil) }
            }
            print("ready")
            fflush(stdout)
        } else {
            window.center()
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            DispatchQueue.main.asyncAfter(deadline: .now() + 20) { self.say(0) }
        }
    }

    private func say(_ index: Int) {
        guard lines.indices.contains(index) else { return }
        self.index = index
        left = lines[index].count
        for (n, line) in lines[index].enumerated() {
            let phrase = AVSpeechUtterance(string: line)
            phrase.voice = AVSpeechSynthesisVoice(language: "en-US")
            phrase.volume = driven ? 0.25 : 1
            // A thinking pause long enough to end the recognizer's sentence.
            phrase.preUtteranceDelay = n > 0 ? 1.3 : 0
            voice.speak(phrase)
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in self?.finishedPhrase() }
    }

    private func finishedPhrase() {
        left -= 1
        guard left == 0 else { return }
        if driven {
            print("done \(index)")
            fflush(stdout)
        } else if index + 1 < lines.count {
            DispatchQueue.main.asyncAfter(deadline: .now() + 25) { self.say(self.index + 1) }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

let app = NSApplication.shared
let meeting = MainActor.assumeIsolated { Meeting() }
app.delegate = meeting
app.setActivationPolicy(driven ? .accessory : .regular)
app.run()
