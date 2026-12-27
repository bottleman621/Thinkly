import AppKit
import UniformTypeIdentifiers
import WebKit

final class Thinkly: NSObject, NSApplicationDelegate, NSMenuItemValidation, WKNavigationDelegate, WKUIDelegate,
                     WKScriptMessageHandler {
    private let smoke = CommandLine.arguments.contains("--smoke-test")
    private let interview = CommandLine.arguments.contains("--test-interview")
    private let call = ["--test-call", "--test-window"].contains { CommandLine.arguments.contains($0) }
    private var testing: Bool { smoke || interview || call }
    private let rehearsal = Rehearsal()
    private let server = LocalServer()
    private let keys = ShortcutKeys()
    private var panel: OverlayPanel!
    private var loaded = false
    private var receivedRegions = false
    private var shown = false // the interface has been on screen at least once
    private var recoveries: [Date] = []
    private var smokeStep = 0
    private var interviewCommands: [String] = []
    private var checking = false
    private var ending = false
    private var capture: NativeCapture?
    private enum Quit: Equatable {
        case idle, preparing(UUID), confirming, flushing
    }
    private var quit: Quit = .idle
    private var quitTimer: Timer?

    func applicationDidFinishLaunching(_ notification: Notification) {
        installMenus()
        guard let screen = NSScreen.main else { fail("No display available."); return }
        let config = WKWebViewConfiguration()
        // Keep timers that relay live captions and window geometry running
        // while the meeting application has focus.
        config.preferences.inactiveSchedulingPolicy = .none
        config.userContentController.add(self, name: "thinkly")
        if testing { config.websiteDataStore = .nonPersistent() }
        if interview && !smoke {
            config.userContentController.addUserScript(WKUserScript(source: Self.interviewFixture,
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        if call {
            config.userContentController.addUserScript(WKUserScript(source: rehearsal.script,
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        if smoke {
            let script = """
                const reportError = reason => window.webkit.messageHandlers.thinkly.postMessage({
                  op: 'script-error', message: String(reason?.message || reason).slice(0,500),
                  stack: String(reason?.stack || '').slice(0,800)
                })
                window.addEventListener('error', e => reportError(e.error || e.message || e.target?.tagName), true)
                window.addEventListener('unhandledrejection', e => reportError(e.reason))
                window.fetch = async () => new Response(JSON.stringify({version: 2, providers: [], native: true}),
                  {headers: {'Content-Type':'application/json'}})
                """
            config.userContentController.addUserScript(WKUserScript(source: script,
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        panel = OverlayPanel(screen: screen, configuration: config)
        panel.browser.navigationDelegate = self
        panel.browser.uiDelegate = self
        if !testing || call {
            capture = NativeCapture(rehearsal: call ? rehearsal : nil) { [weak self] event in
                DispatchQueue.main.async { self?.relay(event) }
            }
        }
        if !testing {
            keys.action = { [weak self] key in self?.dispatch("thinkly-key", key) }
            panel.watchPointer()
        }
        panel.makeKeyAndOrderFront(nil)
        NSApp.activate()
        do {
            try server.start(testing: testing, onReady: { [weak self] in
                guard let self else { return }
                if self.testing { print("Thinkly test server ready on \(self.server.url.port!)") }
                // A page that is still open keeps its session through a restart.
                if !self.loaded { self.load() }
            }, onError: { [weak self] message in self?.fail(message) })
        } catch {
            fail("Could not start the bundled server. Try rebuilding Thinkly.")
        }
        if smoke {
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
                guard let self, !self.ending else { return }
                let probe = """
                    ({w:innerWidth,h:innerHeight,ready:document.readyState, visibility:document.visibilityState,
                      hasBridge:!!window.webkit?.messageHandlers?.thinkly, native:document.documentElement.classList.contains('native'),
                      glass:document.querySelectorAll('[data-glass]').length, scripts:document.scripts.length})
                    """
                self.panel.browser.evaluateJavaScript(probe) { value, error in
                    print("Thinkly diagnostics \(self.panel.browser.bounds) visible \(self.panel.isVisible) active \(NSApp.isActive) occlusion \(self.panel.occlusionState.rawValue) server \(self.server.running) loaded \(self.loaded) page \(self.json(value ?? [:])) \(error?.localizedDescription ?? "")")
                }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + (call ? 110 : interview ? 60 : 15)) { [weak self] in
            guard let self, !self.ending else { return }
            if self.call { self.fail("The rehearsed call timed out."); return }
            if self.interview { self.fail("Synthetic interview timed out."); return }
            if self.smoke || !self.shown {
                self.fail(self.smoke ? "Timed out at stage \(self.smokeStep), with \(self.panel.glassCount) glass regions." :
                    "The Thinkly interface did not become ready.")
            }
        }
    }

    func applicationDidChangeScreenParameters(_ notification: Notification) {
        guard let panel, let screen = panel.screen ?? NSScreen.main else { return }
        panel.setFrame(screen.visibleFrame, display: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        guard !ending else { return false }
        switch quit {
        case .preparing, .flushing:
            // A Dock click reached this instance while AppKit was waiting for
            // our reply. Keep this page and cancel the outstanding termination.
            keepOpen()
            return false
        case .confirming:
            sender.activate()
            return false
        case .idle: break
        }
        panel?.makeKeyAndOrderFront(nil)
        return true
    }

    // The app menu, Command-Q, Dock and WebKit quit command all arrive here.
    // Give the page a chance to finish the current session and retry any saves.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard quit == .idle else { return .terminateLater }
        guard !ending, !testing, loaded else { return .terminateNow }
        let id = UUID()
        quit = .preparing(id)
        scheduleQuitTimer(after: 5) { app in app.preparedToQuit(id, saved: nil) }
        panel.browser.evaluateJavaScript("window.thinklyPrepareQuit()") { [weak self] result, _ in
            self?.preparedToQuit(id, saved: result as? Bool)
        }
        return .terminateLater
    }

    private func scheduleQuitTimer(after seconds: TimeInterval, action: @escaping (Thinkly) -> Void) {
        quitTimer?.invalidate()
        let timer = Timer(timeInterval: seconds, repeats: false) { [weak self] _ in
            if let self { action(self) }
        }
        quitTimer = timer
        RunLoop.main.add(timer, forMode: .common)
    }

    private func preparedToQuit(_ id: UUID, saved: Bool?) {
        guard quit == .preparing(id) else { return }
        quitTimer?.invalidate()
        if saved != true {
            quit = .confirming
            NSApp.activate()
            let alert = NSAlert()
            alert.messageText = saved == false ? "Some sessions could not be saved." : "Thinkly could not confirm that your sessions were saved."
            alert.informativeText = "Keep Thinkly open to export unsaved sessions or free up storage. Quitting now may lose unsaved changes."
            alert.addButton(withTitle: "Keep Open")
            alert.addButton(withTitle: "Quit Anyway").hasDestructiveAction = true
            guard alert.runModal() == .alertSecondButtonReturn else { keepOpen(); return }
        }
        // WebKit can still be flushing local storage after the JS write returns.
        quit = .flushing
        panel.orderOut(nil)
        keys.unregister()
        capture?.stop()
        scheduleQuitTimer(after: 1.5) { app in
            guard app.quit == .flushing else { return }
            NSApp.reply(toApplicationShouldTerminate: true)
        }
    }

    private func keepOpen() {
        quitTimer?.invalidate()
        quit = .idle
        NSApp.reply(toApplicationShouldTerminate: false)
        panel?.makeKeyAndOrderFront(nil)
        NSApp.activate()
    }

    func applicationWillTerminate(_ notification: Notification) {
        shutdown()
    }

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        guard panel != nil, NSScreen.screens.count > 1 else { return nil }
        let menu = NSMenu()
        menu.addItem(withTitle: "Move to Next Display", action: #selector(moveToNextDisplay), keyEquivalent: "").target = self
        return menu
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        item.action != #selector(moveToNextDisplay) || (panel != nil && NSScreen.screens.count > 1)
    }

    @objc private func moveToNextDisplay() {
        panel?.moveToNextDisplay()
    }

    private func shutdown() {
        guard !ending else { return }
        ending = true
        keys.unregister()
        capture?.stop()
        rehearsal.closeMeeting()
        panel?.stopWatching()
        panel?.browser.configuration.userContentController.removeScriptMessageHandler(forName: "thinkly")
        panel?.orderOut(nil)
        server.stop()
    }

    private func fail(_ message: String) {
        guard !ending else { return }
        shutdown()
        if testing {
            FileHandle.standardError.write(Data(("Thinkly test failed: " + message + "\n").utf8))
            exit(1)
        }
        NSApp.activate()
        let alert = NSAlert()
        alert.messageText = "Thinkly couldn’t continue"
        alert.informativeText = message
        alert.addButton(withTitle: "Quit")
        alert.runModal()
        NSApp.terminate(nil)
    }

    private func load() {
        panel.browser.load(URLRequest(url: server.url, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    /// Capture belongs to the page that started it.
    private func leavePage() {
        capture?.stop()
        panel.setRegions([])
        receivedRegions = false
        loaded = false
        keys.unregister()
    }

    // The page saves a live session as it goes and puts it in History when it
    // opens again, so a new page is better than quitting in the middle of a call.
    private func recover(_ message: String) {
        guard !ending else { return }
        let attempt = Date()
        recoveries = recoveries.filter { attempt.timeIntervalSince($0) < 60 } + [attempt]
        guard shown, !testing, recoveries.count <= 3 else { fail(message); return }
        NSLog("%@ Opening it again.", message)
        leavePage()
        // Without a server, wait for its restart to load the page.
        if server.running { load() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
            guard let self, self.recoveries.last == attempt, !self.loaded || !self.receivedRegions else { return }
            self.fail("The Thinkly interface did not open again.")
        }
    }

    private func installMenus() {
        let menu = NSMenu()
        let application = NSMenu(title: "Thinkly")
        menu.addItem(withTitle: "Thinkly", action: nil, keyEquivalent: "").submenu = application
        application.addItem(withTitle: "About Thinkly", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        application.addItem(.separator())
        application.addItem(withTitle: "Move to Next Display", action: #selector(moveToNextDisplay), keyEquivalent: "")
        application.addItem(.separator())
        application.addItem(withTitle: "Quit Thinkly", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = NSMenu(title: "Edit")
        menu.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
        for (title, selector, key) in [("Undo", "undo:", "z"), ("Redo", "redo:", "Z"),
                                      ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
                                      ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        NSApp.mainMenu = menu
    }

    // Take the shortcuts from other apps only while Thinkly is listening.
    private func relay(_ event: [String: Any]) {
        guard !ending, quit != .flushing else { return }
        if call, event["type"] as? String == "error" {
            fail(event["text"] as? String ?? "Could not start rehearsal capture.")
            return
        }
        dispatch("thinkly-capture", event)
        guard !testing, !ending, loaded else { return }
        switch event["type"] as? String {
        case "ready":
            let unavailable = keys.register()
            if !unavailable.isEmpty {
                let names = unavailable.joined(separator: " and ")
                dispatch("thinkly-capture", ["type": "warning", "text":
                    "Another app is using \(names). Use the buttons in Thinkly instead."])
            }
        case "ended", "error": keys.unregister()
        default: break
        }
    }

    // Speech and capture reach the page even while the server restarts.
    private func dispatch(_ name: String, _ detail: Any) {
        guard !ending, loaded else { return }
        panel.browser.callAsyncJavaScript("window.dispatchEvent(new CustomEvent(eventName, {detail: payload}));",
            arguments: ["eventName": name, "payload": detail], in: nil, in: .page, completionHandler: nil)
    }

    private func trusted(_ frame: WKFrameInfo) -> Bool {
        let origin = frame.securityOrigin
        return frame.isMainFrame && origin.protocol == "http"
            && origin.host == server.url.host && origin.port == server.url.port
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // Only the initial load and deliberate recovery after leavePage() can navigate.
        let allowed = !loaded && action.navigationType == .other && server.running &&
            action.targetFrame?.isMainFrame == true && action.request.url == server.url &&
            action.request.httpMethod == "GET"
        if smoke { print("Thinkly navigation allowed \(allowed), main \(action.targetFrame?.isMainFrame == true), correct origin \(action.request.url == server.url), method \(action.request.httpMethod ?? "none")") }
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if loaded { leavePage() }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        if interview && !smoke {
            webView.evaluateJavaScript("window.dispatchEvent(new Event('thinkly-test'))")
        }
        if call {
            rehearsal.prepare { [weak self] ok in
                guard let self else { return }
                guard ok else { self.fail("No system voice is available for the rehearsal."); return }
                webView.evaluateJavaScript("window.dispatchEvent(new Event('thinkly-test'))")
            }
        }
        checkSmokeTest()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loadFailed("Could not open the local Thinkly interface.", error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loadFailed("Could not load Thinkly.", error)
    }

    private func loadFailed(_ message: String, _ error: Error) {
        // A newer load replaced this one.
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        recover(message + " " + error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        recover("The web view closed unexpectedly. Capture stopped.")
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard !testing, trusted(frame) else { completionHandler(nil); return }
        let picker = NSOpenPanel()
        picker.canChooseDirectories = false
        picker.allowsMultipleSelection = parameters.allowsMultipleSelection
        picker.allowedContentTypes = ["pdf", "txt", "md", "markdown", "json"].compactMap { UTType(filenameExtension: $0) }
        NSApp.activate() // clicking the panel does not
        completionHandler(picker.runModal() == .OK ? picker.urls : nil)
    }

    private func save(_ name: String, text: String) {
        let picker = NSSavePanel()
        picker.allowedContentTypes = [UTType(filenameExtension: "md") ?? .plainText]
        picker.nameFieldStringValue = URL(fileURLWithPath: name).lastPathComponent
        NSApp.activate()
        guard picker.runModal() == .OK, let destination = picker.url else { return }
        do { try text.write(to: destination, atomically: true, encoding: .utf8) }
        catch { NSAlert(error: error).runModal() }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if smoke, !trusted(message.frameInfo) {
            let origin = message.frameInfo.securityOrigin
            print("Thinkly rejected \(origin.protocol) host matches \(origin.host == server.url.host) port \(origin.port) main \(message.frameInfo.isMainFrame)")
        }
        guard !ending, quit != .flushing, trusted(message.frameInfo),
              let command = message.body as? [String: Any], let op = command["op"] as? String else { return }
        switch op {
        case "start" where interview && !smoke:
            guard command["source"] as? String == "tab" else { fail("Unexpected capture request."); return }
            interviewCommands.append(op)
            dispatch("thinkly-capture", ["type": "ready", "screen": true, "audio": true])
        case let operation where interview && ["pause", "resume", "stop"].contains(operation):
            interviewCommands.append(operation)
        case "test-result" where interview && !smoke:
            let flags = ["status", "model", "sent", "reply", "slide", "paused", "followup", "updatedSlide", "stopped"]
            let times = ["ms", "followupMs"]
            var checks = command.filter { (flags + times).contains($0.key) && $0.value is NSNumber }
            checks["lifecycle"] = interviewCommands == ["start", "pause", "resume", "stop"]
            print("Thinkly synthetic interview (ChatGPT, GPT-6.3-Astra, Medium, Fast) \(json(checks))")
            guard times.allSatisfy({ (1...20000).contains(checks[$0] as? Int ?? 0) }),
                  (flags + ["lifecycle"]).allSatisfy({ checks[$0] as? Bool == true }) else {
                fail("Synthetic interview checks failed.")
                return
            }
            shutdown()
            NSApp.terminate(nil)
        case "rehearse" where call:
            rehearsal.say(command["index"] as? Int ?? -1) { [weak self] in self?.dispatch("thinkly-rehearsal", true) }
        case "test-result" where call:
            let turns = command["turns"] as? [[String: Any]] ?? []
            for turn in turns { print((turn["ok"] as? Bool == true ? "OK   " : "FAIL ") + json(turn)) }
            print("Heard: " + json(command["lines"] ?? []))
            guard turns.count == Rehearsal.turns.count, turns.allSatisfy({ $0["ok"] as? Bool == true }) else {
                fail("The rehearsed call had missed or incorrect turns.")
                return
            }
            print("PASS rehearsed call: spoken audio, on-device transcription, overlay and ChatGPT")
            shutdown()
            NSApp.terminate(nil)
        case "script-error" where smoke:
            print("Thinkly web error \(json(command))")
        case "regions":
            guard let rects = command["rects"] as? [[String: Any]] else { return }
            panel.setRegions(rects)
            if !receivedRegions, !rects.isEmpty {
                receivedRegions = true
                shown = true
                if smoke {
                    let safeRects = rects.prefix(10).map { rect in
                        rect.filter { ["x", "y", "width", "height", "radius", "blur"].contains($0.key) && $0.value is NSNumber }
                    }
                    print("Thinkly WKWebView \(panel.browser.bounds.size) regions \(json(safeRects))")
                }
            }
            checkSmokeTest()
        case "quit" where !testing:
            NSApp.terminate(nil)
        case "display" where !testing:
            moveToNextDisplay()
        case "export" where !testing:
            if let name = command["name"] as? String, let text = command["text"] as? String { save(name, text: text) }
        case "start", "pause", "resume", "stop":
            if op == "stop" { keys.unregister() }
            capture?.handle(command)
        default:
            break
        }
    }

    // Only the two synthetic turns can reach the provider. For the follow-up,
    // compare the history against the first response from the server itself.
    private static let interviewFixture = #"""
        (() => {
          const get = s => document.querySelector(s)
          const questions = [
            'What are the project name and completion percentage on this slide?',
            'What about the next slide, which project is it and what percentage is complete?'
          ]
          const check = {status:false, model:false, sent:false, reply:false, slide:false, ms:0,
                         paused:false, followup:false, updatedSlide:false, stopped:false, followupMs:0}
          const real = window.fetch.bind(window)
          let image = '', turn = 0, attempts = 0, firstAnswer
          window.fetch = async (url, init) => {
            if (url === '/api/status' && !init?.body) return real(url, init)
            attempts++
            if (url !== '/api/answer' || !image || turn >= 2 || attempts !== turn + 1) throw Error()
            const p = JSON.parse(init.body)
            const transcript = questions.slice(0, turn + 1).map(q => 'Them: ' + q).join('\n')
            const history = turn ? 'Question: ' + questions[0] + '\nAnswer: ' + await firstAnswer : ''
            if (p.provider !== 'codex' || p.mode !== 'Interview' || p.profile !== '' || p.history !== history ||
                p.image !== image || p.question !== questions[turn] || p.transcript !== transcript) throw Error()
            turn++
            const response = await real(url, init)
            if (turn === 1) {
              firstAnswer = response.clone().text().then(body => body.trim().split('\n')
                .map(line => JSON.parse(line).delta || '').join('')).catch(() => '')
            }
            return response
          }
          async function wait(test, timeout = 4000) {
            const start = performance.now()
            while (!test()) {
              if (performance.now() - start > timeout) throw Error()
              await new Promise(resolve => setTimeout(resolve, 40))
            }
          }
          window.addEventListener('thinkly-test', async () => {
            try {
              const status = await (await fetch('/api/status', {headers:{'x-thinkly':'1'}})).json()
              const provider = status.providers.find(p => p.id === 'codex')
              check.status = !!provider?.available && provider.name === 'ChatGPT'
              check.model = provider?.detail === 'Interview · GPT-6.3-Astra · Medium · Fast'
              if (!check.status || !check.model) return
              await wait(() => get('.startNow'))
              get('.startNow').click()
              await wait(() => get('form.setup .fine')?.textContent.includes('ChatGPT'))
              get('form.setup').requestSubmit()
              await wait(() => get('.dock .end'))
              const slide = document.createElement('canvas')
              slide.width = 960
              slide.height = 360
              const ctx = slide.getContext('2d')
              const emit = detail => window.dispatchEvent(new CustomEvent('thinkly-capture', {detail}))
              async function ask(index, project, percent) {
                ctx.fillStyle = '#fff'
                ctx.fillRect(0,0,960,360)
                ctx.fillStyle = '#142138'
                ctx.font = 'bold 64px sans-serif'
                ctx.fillText('Project ' + project, 50, 135)
                ctx.fillText('Completion: ' + percent + '%', 50, 250)
                image = slide.toDataURL('image/jpeg', 0.94)
                if (!image.startsWith('data:image/jpeg;base64,')) throw Error()
                emit({type:'frame', url:image})
                const start = performance.now()
                emit({type:'final', text:questions[index]})
                await wait(() => get('.response h3')?.textContent === questions[index] && get('.response .trace'), 20000)
                check[index ? 'followupMs' : 'ms'] = Math.ceil(performance.now() - start)
                const answer = get('.response .prose')
                check[index ? 'followup' : 'reply'] = !!answer?.getClientRects().length && !get('.response .warning') &&
                              get('.response .trace').textContent.includes('ChatGPT')
                image = ''
                return answer.innerText
              }
              const first = await ask(0, 'LANTERN', 87)
              check.slide = /lantern/i.test(first) && /\b87\b|eighty[- ]seven/i.test(first)
              if (!check.reply || !check.slide) return
              get('.dock .pause').click()
              await wait(() => get('.dock .pause[title="Resume"]'))
              emit({type:'final', text:'What is the launch date?'})
              await new Promise(resolve => setTimeout(resolve, 750))
              get('.dock .pause').click()
              await wait(() => get('.dock .pause[title="Pause"]'))
              get('.logToggle').click()
              await wait(() => get('.lines .line'))
              check.paused = attempts === 1 && document.querySelectorAll('.lines .line').length === 1 &&
                             get('.lines .line').textContent.includes(questions[0])
              if (!check.paused) return
              const second = await ask(1, 'ORCHID', 64)
              check.updatedSlide = /orchid/i.test(second) && /\b64\b|sixty[- ]four/i.test(second)
              get('.dock .end').click()
              await wait(() => get('.dock .startNow'))
              emit({type:'final', text:'What is the last milestone?'})
              await new Promise(resolve => setTimeout(resolve, 750))
              check.stopped = !get('.dock .end') && document.querySelectorAll('.lines .line').length === 2
              check.sent = turn === 2 && attempts === 2
            } finally {
              window.webkit.messageHandlers.thinkly.postMessage({op:'test-result', ...check})
            }
          }, {once:true})
        })()
        """#

    private func json(_ object: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: .sortedKeys) else { return "null" }
        return String(decoding: data, as: UTF8.self)
    }

    private func checkSmokeTest() {
        guard smoke, loaded, receivedRegions, !ending, !checking else { return }
        let collapsed = smokeStep == 1
        let expected = collapsed ? 1 : 3
        guard panel.glassCount == expected else { return }
        checking = true
        // Probe WebKit's rendered layout and computed styles. Never take a
        // screenshot or retrieve the page's text or the user's screen contents.
        let js = #"""
            (() => {
                const body = document.body.innerText.toLowerCase()
                const rects = Array.from(document.querySelectorAll('[data-glass]'), e => e.getBoundingClientRect())
                let point
                for (let y = 12; y < innerHeight && !point; y += 32) {
                    for (let x = 12; x < innerWidth; x += 32) {
                        if (!rects.some(r => x >= r.left-6 && x <= r.right+6 && y >= r.top-6 && y <= r.bottom+6)) {
                            point = {x, y}
                            break
                        }
                    }
                }
                if (!point) return null
                const layers = new Set([...document.querySelectorAll('html,body,#root,main.desktop'),
                    ...document.elementsFromPoint(point.x, point.y)])
                const clear = style => style.backgroundImage === 'none' &&
                    /^(transparent|rgba?\([^)]*,\s*0\)|[^()]+\([^)]*\/\s*0\))$/.test(style.backgroundColor)
                const cssClear = Array.from(layers).every(node => clear(getComputedStyle(node)) &&
                    ['::before','::after'].every(part => {
                        const style = getComputedStyle(node,part)
                        return ['none','normal'].includes(style.content) || style.display === 'none' || clear(style)
                    }))
                return {width: innerWidth, height: innerHeight, thinkly: body.includes('thinkly'),
                    liveInsights: body.includes('live insights'), aiResponse: body.includes('ai response'),
                    cssClear, x: point.x, y: point.y}
            })()
            """#
        panel.browser.evaluateJavaScript(js) { [weak self] result, error in
            guard let self, !self.ending else { return }
            guard let values = result as? [String: Any], error == nil,
                  let x = values["x"] as? Double, let y = values["y"] as? Double else {
                self.fail("The WebKit rendering check returned no result.")
                return
            }
            let checks = self.panel.smokeChecks(outside: CGPoint(x: x, y: y), expected: expected)
            print("Thinkly stage \(self.smokeStep) count \(expected): \(self.json(values)) \(self.json(checks))")
            guard checks.values.allSatisfy({ $0 }),
                  values["thinkly"] as? Bool == true, values["cssClear"] as? Bool == true,
                  values["liveInsights"] as? Bool == !collapsed, values["aiResponse"] as? Bool == !collapsed else {
                self.fail("The interface or its transparent background failed the stage \(self.smokeStep) checks.")
                return
            }
            if self.smokeStep == 2 {
                self.shutdown()
                NSApp.terminate(nil)
                return
            }
            self.smokeStep += 1
            self.checking = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                self.dispatch("thinkly-key", "toggle")
            }
        }
    }
}

// This opt-in diagnostic has no UI, server, global shortcuts or device access.
if CommandLine.arguments.contains("--test-speech") {
    exit(NativeCapture.testSpeech())
}

let application = NSApplication.shared
let controller = Thinkly()
application.delegate = controller
application.setActivationPolicy(.regular)
application.run()
