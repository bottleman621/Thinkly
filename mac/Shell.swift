import AppKit
import Carbon
import Darwin
import WebKit

/// Start a private child and wait for its own listen callback. Never load a
/// service that happened to be running on this port before the app started.
/// Once it has worked, start it again whenever it exits: a call can go on
/// listening in the meantime.
final class LocalServer {
    private(set) var url = URL(string: "http://127.0.0.1:5186/")!
    private var child = Process()
    private var input = Pipe()
    private var output = Pipe()
    private var line = Data()
    private var ready = false
    private var stopping = false
    private var restarts = false
    private var launched = Date()
    private var delay = 0.0
    private var onReady: () -> Void = {}
    private var onError: (String) -> Void = { _ in }
    var running: Bool { ready && !stopping && child.isRunning }

    // Test instances use an ephemeral localhost origin. The packaged server
    // still has to signal a successful bind before we allow WebKit to load it.
    private static func testPort() throws -> Int {
        let socket = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        guard socket >= 0 else { throw URLError(.cannotConnectToHost) }
        defer { Darwin.close(socket) }
        var address = sockaddr_in()
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        address.sin_len = UInt8(length)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        let bound = withUnsafeMutablePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(socket, $0, length) == 0 && getsockname(socket, $0, &length) == 0
            }
        }
        let port = Int(UInt16(bigEndian: address.sin_port))
        guard bound, port > 0, port != 5186 else { throw URLError(.cannotConnectToHost) }
        return port
    }

    /// `onReady` runs again after every restart.
    func start(testing: Bool, onReady: @escaping () -> Void, onError: @escaping (String) -> Void) throws {
        if testing { url = URL(string: "http://127.0.0.1:\(try Self.testPort())/")! }
        self.onError = onError
        self.onReady = { [weak self] in
            self?.restarts = !testing
            onReady()
        }
        try launch()
    }

    private func launch() throws {
        launched = Date()
        ready = false
        guard let resources = Bundle.main.resourceURL else { throw CocoaError(.fileNoSuchFile) }
        line = Data()
        let child = Process()
        input = Pipe()
        output = Pipe()
        self.child = child
        let inherited = ProcessInfo.processInfo.environment
        let allow = ["HOME", "USER", "TMPDIR", "LANG", "CODEX_HOME", "CODEX_BIN",
                     "CODEX_MODEL", "OPENAI_API_KEY", "OPENAI_MODEL"]
        var environment = inherited.filter { allow.contains($0.key) }
        environment["PORT"] = String(url.port!)
        environment["PATH"] = resources.appendingPathComponent("bin").path +
            ":/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        child.executableURL = resources.appendingPathComponent("bin/node")
        child.currentDirectoryURL = resources
        child.environment = environment
        child.arguments = ["launcher.mjs"]
        child.standardInput = input
        child.standardOutput = output
        child.standardError = FileHandle.nullDevice
        output.fileHandleForReading.readabilityHandler = { [weak self, weak child] file in
            let bytes = file.availableData
            if bytes.isEmpty { file.readabilityHandler = nil; return }
            DispatchQueue.main.async {
                guard let self, let child, child === self.child, !self.ready, !self.stopping else { return }
                self.line.append(bytes)
                let expected = "Thinkly ready at http://127.0.0.1:" + String(self.url.port!) + "\n"
                guard self.line.range(of: Data(expected.utf8)) != nil else { return }
                self.ready = true
                if child.isRunning { self.onReady() }
            }
        }
        child.terminationHandler = { [weak self] child in
            DispatchQueue.main.async {
                guard let self, child === self.child, !self.stopping else { return }
                if self.restarts { self.relaunch(); return }
                self.onError(self.ready ? "The local Thinkly server stopped." :
                    "The local server could not start. Check whether another app is using port \(self.url.port!).")
            }
        }
        try child.run()
    }

    // Back off while it keeps failing, for example when the port is taken.
    private func relaunch() {
        delay = Date().timeIntervalSince(launched) > 30 ? 0.2 : min(max(delay, 0.1) * 2, 10)
        NSLog("The local Thinkly server stopped. Starting it again in %.1f s.", delay)
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self, !self.stopping else { return }
            do { try self.launch() } catch { self.relaunch() }
        }
    }

    func stop() {
        guard !stopping else { return }
        stopping = true
        output.fileHandleForReading.readabilityHandler = nil
        try? input.fileHandleForWriting.close()
        if child.isRunning { child.terminate() }
    }
}

private final class TopLeftView: NSView {
    override var isFlipped: Bool { true }
}

private final class FirstClickWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    // Crash recovery can leave a previous copy of the local page in history.
    // Navigating to it would tear down the current session.
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        let navigation = ["WKMenuItemIdentifierReload", "WKMenuItemIdentifierGoBack", "WKMenuItemIdentifierGoForward"]
        menu.items.removeAll { navigation.contains($0.identifier?.rawValue ?? "") }
    }
}

/// AppKit and WebKit use points/CSS pixels, irrespective of Retina scale.
private struct Region {
    let frame: CGRect
    let radius: CGFloat
    let blur: Bool
    let path: CGPath

    init?(_ value: [String: Any]) {
        guard let x = value["x"] as? Double, let y = value["y"] as? Double,
              let width = value["width"] as? Double, let height = value["height"] as? Double,
              [x, y, width, height].allSatisfy({ $0.isFinite && abs($0) < 100_000 }),
              width > 0, height > 0 else { return nil }
        frame = CGRect(x: x, y: y, width: width, height: height)
        radius = min(max(0, value["radius"] as? Double ?? 0), width / 2, height / 2)
        blur = value["blur"] as? Bool == true
        path = CGPath(roundedRect: frame, cornerWidth: radius, cornerHeight: radius, transform: nil)
    }
}

final class OverlayPanel: NSPanel {
    let browser: WKWebView
    private let root = TopLeftView()
    private var glass: [NSVisualEffectView] = []
    private var regions: [Region] = []
    private var mouseTimer: Timer?
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }

    init(screen: NSScreen, configuration: WKWebViewConfiguration) {
        let rect = screen.visibleFrame
        browser = FirstClickWebView(frame: CGRect(origin: .zero, size: rect.size), configuration: configuration)
        // A regular app's panel only joins another app's full-screen Space with
        // this mask. It also leaves keyboard focus in the meeting after a click.
        super.init(contentRect: rect, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        title = "Thinkly"
        isReleasedWhenClosed = false
        isFloatingPanel = true
        hidesOnDeactivate = false
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        isMovable = false
        isOpaque = false
        hasShadow = false
        backgroundColor = .clear
        ignoresMouseEvents = true
        root.wantsLayer = true
        root.layer?.backgroundColor = NSColor.clear.cgColor
        contentView = root
        browser.autoresizingMask = [.width, .height]
        browser.underPageBackgroundColor = .clear
        // On macOS, underPageBackgroundColor alone only changes overscroll.
        if browser.responds(to: NSSelectorFromString("setDrawsBackground:")) ||
            browser.responds(to: NSSelectorFromString("_setDrawsBackground:")) {
            browser.setValue(false, forKey: "drawsBackground")
        }
        root.addSubview(browser)
        setFrame(rect, display: false)
    }

    func watchPointer() {
        let timer = Timer(timeInterval: 1.0 / 60, repeats: true) { [weak self] _ in
            self?.updatePointer()
        }
        RunLoop.main.add(timer, forMode: .common)
        mouseTimer = timer
    }

    func stopWatching() {
        mouseTimer?.invalidate()
        mouseTimer = nil
    }

    private func updatePointer() {
        // Preserve ownership of a drag until the mouse is released, including
        // drags that started in the meeting app underneath the panel.
        guard NSEvent.pressedMouseButtons == 0 else { return }
        routePointer(screenPoint: NSEvent.mouseLocation)
    }

    private func routePointer(screenPoint: NSPoint) {
        let point = root.convert(convertPoint(fromScreen: screenPoint), from: nil)
        let passThrough = !regions.contains { $0.path.contains(point) }
        if ignoresMouseEvents != passThrough { ignoresMouseEvents = passThrough }
    }

    /// The page moves its panels inside the new display when its size changes.
    func moveToNextDisplay() {
        let screens = NSScreen.screens
        guard screens.count > 1 else { return }
        let current = screens.firstIndex { $0.frame == screen?.frame } ?? 0
        setFrame(screens[(current + 1) % screens.count].visibleFrame, display: true)
    }

    func setRegions(_ values: [[String: Any]]) {
        regions = values.prefix(128).compactMap(Region.init)
        let frosted = regions.filter(\.blur)
        while glass.count > frosted.count { glass.removeLast().removeFromSuperview() }
        for (index, region) in frosted.enumerated() {
            if index == glass.count {
                let effect = NSVisualEffectView()
                effect.material = .hudWindow
                effect.appearance = NSAppearance(named: .darkAqua)
                effect.blendingMode = .behindWindow
                effect.state = .active
                effect.alphaValue = 0.5
                effect.wantsLayer = true
                effect.layer?.masksToBounds = true
                root.addSubview(effect, positioned: .below, relativeTo: browser)
                glass.append(effect)
            }
            let effect = glass[index]
            effect.frame = region.frame
            effect.layer?.cornerRadius = region.radius
        }
        if mouseTimer != nil { updatePointer() }
    }

    var glassCount: Int { glass.count }

    /// Exercise the actual AppKit routing logic without moving the cursor,
    /// generating clicks, capturing an image, or observing another application.
    func smokeChecks(outside: CGPoint, expected: Int) -> [String: Bool] {
        let previous = ignoresMouseEvents
        defer { ignoresMouseEvents = previous }
        func passesThrough(_ point: CGPoint) -> Bool {
            routePointer(screenPoint: NSPoint(x: frame.minX + point.x, y: frame.maxY - point.y))
            return ignoresMouseEvents
        }
        let frosted = regions.filter(\.blur)
        let inside = frosted.allSatisfy { !passesThrough(CGPoint(x: $0.frame.midX, y: $0.frame.midY)) }
        let positioned = zip(glass, frosted).allSatisfy { view, region in
            view.superview === root && view.blendingMode == .behindWindow && view.state == .active &&
            !view.isHidden && view.alphaValue > 0 && view.alphaValue < 1 &&
            abs(view.frame.minX - region.frame.minX) < 1 && abs(view.frame.minY - region.frame.minY) < 1 &&
            abs(view.frame.width - region.frame.width) < 1 && abs(view.frame.height - region.frame.height) < 1
        }
        let readsBackground = browser.responds(to: NSSelectorFromString("drawsBackground")) ||
            browser.responds(to: NSSelectorFromString("_drawsBackground"))
        let webClear = readsBackground ? browser.value(forKey: "drawsBackground") as? Bool == false : !browser.isOpaque
        return [
            "windowClear": !isOpaque && backgroundColor.alphaComponent == 0 && root.layer?.backgroundColor?.alpha == 0,
            "webKitClear": webClear && browser.underPageBackgroundColor.alphaComponent == 0,
            "glassAligned": positioned && glass.count == expected && frosted.count == expected,
            "panelsAcceptClicks": inside,
            "outsidePassesThrough": passesThrough(outside) && !glass.contains(where: { $0.frame.contains(outside) })
        ]
    }
}

/// Register exactly two commands. No keyboard event tap or accessibility grant.
final class ShortcutKeys {
    private var keys: [EventHotKeyRef] = []
    private var handler: EventHandlerRef?
    private static let signature: OSType = 0x54484B59 // THKY
    var action: ((String) -> Void)?

    /// Returns the shortcuts that will not reach Thinkly.
    func register() -> [String] {
        guard handler == nil else { return [] }
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let target = GetApplicationEventTarget()
        let status = InstallEventHandler(target, { _, event, context in
            guard let event, let context else { return OSStatus(eventNotHandledErr) }
            var id = EventHotKeyID()
            let result = GetEventParameter(event, EventParamName(kEventParamDirectObject),
                                            EventParamType(typeEventHotKeyID), nil,
                                            MemoryLayout<EventHotKeyID>.size, nil, &id)
            guard result == noErr, id.signature == ShortcutKeys.signature else {
                return OSStatus(eventNotHandledErr)
            }
            let owner = Unmanaged<ShortcutKeys>.fromOpaque(context).takeUnretainedValue()
            owner.action?(id.id == 1 ? "ask" : "toggle")
            return noErr
        }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), &handler)
        let shortcuts = [(kVK_Return, "⌘↩"), (kVK_ANSI_Backslash, "⌘\\")]
        guard status == noErr else { return shortcuts.map(\.1) }
        var unavailable: [String] = []
        for (index, (code, name)) in shortcuts.enumerated() {
            let id = EventHotKeyID(signature: Self.signature, id: UInt32(index + 1))
            // A normal registration succeeds but stays silent while another app
            // holds the key exclusively. Only an exclusive request reports that.
            var probe: EventHotKeyRef?
            let taken = RegisterEventHotKey(UInt32(code), UInt32(cmdKey), id, target,
                                            OptionBits(kEventHotKeyExclusive), &probe) == OSStatus(eventHotKeyExistsErr)
            if let probe { UnregisterEventHotKey(probe) }
            var key: EventHotKeyRef?
            let added = RegisterEventHotKey(UInt32(code), UInt32(cmdKey), id, target, 0, &key) == noErr
            if let key { keys.append(key) }
            if taken || !added {
                unavailable.append(name)
                NSLog("A Thinkly shortcut is already in use (key %d).", code)
            }
        }
        return unavailable
    }

    func unregister() {
        for key in keys { UnregisterEventHotKey(key) }
        keys.removeAll()
        if let handler { RemoveEventHandler(handler) }
        handler = nil
    }
}
