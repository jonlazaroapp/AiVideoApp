// Reel Studio desktop app: a native macOS window around the local editor (app/server.mjs).
// It starts the Node server if it isn't already running, shows the UI in a WKWebView,
// and stops the server again on quit (only if this app started it).
import AppKit
import WebKit

let PORT = 4317
let BASE = URL(string: "http://localhost:\(PORT)/")!

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var server: Process?
    var splash: NSTextField!
    var downloads: [ObjectIdentifier: URL] = [:]

    // Project folder is baked into Info.plist at build time.
    lazy var root: String = Bundle.main.object(forInfoDictionaryKey: "ReelStudioRoot") as? String ?? ""
    lazy var logURL: URL = {
        let dir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("Reel Studio.log")
    }()

    func applicationDidFinishLaunching(_ n: Notification) {
        buildMenu()
        let cfg = WKWebViewConfiguration()
        cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")
        cfg.mediaTypesRequiringUserActionForPlayback = []
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "Reel Studio"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(red: 0.043, green: 0.047, blue: 0.059, alpha: 1)
        window.minSize = NSSize(width: 1100, height: 700)
        window.center()
        window.setFrameAutosaveName("ReelStudioMain")
        window.contentView = web

        splash = NSTextField(labelWithString: "Starting Reel Studio…")
        splash.textColor = NSColor(white: 0.6, alpha: 1)
        splash.font = .systemFont(ofSize: 15, weight: .medium)
        splash.translatesAutoresizingMaskIntoConstraints = false
        web.addSubview(splash)
        NSLayoutConstraint.activate([splash.centerXAnchor.constraint(equalTo: web.centerXAnchor),
                                     splash.centerYAnchor.constraint(equalTo: web.centerYAnchor)])
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        isServerUp { up in
            if up { self.loadUI() } else { self.startServer() }
        }
    }

    // MARK: server
    func isServerUp(_ done: @escaping (Bool) -> Void) {
        var req = URLRequest(url: BASE.appendingPathComponent("api/state"))
        req.timeoutInterval = 1.5
        URLSession.shared.dataTask(with: req) { _, res, _ in
            let ok = (res as? HTTPURLResponse)?.statusCode == 200
            DispatchQueue.main.async { done(ok) }
        }.resume()
    }

    func startServer() {
        guard !root.isEmpty, FileManager.default.fileExists(atPath: root + "/app/server.mjs") else {
            return fail("Couldn't find the project folder:\n\(root)\n\nRebuild the app with app/desktop/build.sh.")
        }
        let node = ["/usr/local/bin/node", "/opt/homebrew/bin/node"].first { FileManager.default.isExecutableFile(atPath: $0) }
        guard let node else { return fail("Node.js wasn't found in /usr/local/bin or /opt/homebrew/bin.") }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: node)
        p.arguments = ["app/server.mjs"]
        p.currentDirectoryURL = URL(fileURLWithPath: root)
        var env = ProcessInfo.processInfo.environment
        // Apps opened from Finder get a bare PATH; add where ffmpeg, whisper, python3 and npx live.
        env["PATH"] = ["/opt/homebrew/bin", "/usr/local/bin", "/Library/Frameworks/Python.framework/Versions/3.14/bin",
                       "/usr/bin", "/bin", "/usr/sbin", "/sbin", env["PATH"] ?? ""].joined(separator: ":")
        env["PORT"] = String(PORT)
        p.environment = env
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        if let h = try? FileHandle(forWritingTo: logURL) { p.standardOutput = h; p.standardError = h }
        do { try p.run() } catch { return fail("Couldn't start the editor server: \(error.localizedDescription)") }
        server = p
        waitForServer(tries: 60)
    }

    func waitForServer(tries: Int) {
        isServerUp { up in
            if up { return self.loadUI() }
            if tries <= 0 || self.server?.isRunning == false {
                return self.fail("The editor server didn't start. Details are in ~/Library/Logs/Reel Studio.log")
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.waitForServer(tries: tries - 1) }
        }
    }

    func loadUI() { web.load(URLRequest(url: BASE)) }

    func fail(_ msg: String) {
        splash.stringValue = msg
        splash.maximumNumberOfLines = 0
        splash.alignment = .center
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) {
        if let p = server, p.isRunning { p.terminate(); p.waitUntilExit() }
    }
    func applicationDidBecomeActive(_ n: Notification) {
        // Picks up a Facebook connection finished in the default browser.
        // Picks up a Facebook or YouTube connection finished in the default browser.
        web?.evaluateJavaScript("typeof refreshFb === 'function' && refreshFb(); typeof refreshYt === 'function' && refreshYt(); typeof wzRefreshUpload === 'function' && wzRefreshUpload()", completionHandler: nil)
    }

    // MARK: navigation: keep the editor in-app, everything else in the default browser
    func isLocal(_ u: URL) -> Bool { ["localhost", "127.0.0.1"].contains(u.host ?? "") && u.port == PORT }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = a.request.url else { return decisionHandler(.cancel) }
        if a.shouldPerformDownload { return decisionHandler(.download) }
        if isLocal(u) && (u.path == "/api/fb/connect" || u.path == "/api/yt/connect") {
            // Facebook and Google sign-in run in the default browser (Google blocks embedded views); they redirect back to this server.
            NSWorkspace.shared.open(u); return decisionHandler(.cancel)
        }
        if isLocal(u) || u.scheme == "about" || u.scheme == "blob" || u.scheme == "data" { return decisionHandler(.allow) }
        NSWorkspace.shared.open(u)
        decisionHandler(.cancel)
    }

    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(r.canShowMIMEType ? .allow : .download)
    }

    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { splash.isHidden = true }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        splash.isHidden = false; fail("Couldn't open the editor: \(e.localizedDescription)")
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

    // target=_blank links → default browser
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { NSWorkspace.shared.open(u) }
        return nil
    }

    // MARK: downloads → ~/Downloads, then show in Finder
    func webView(_ w: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func webView(_ w: WKWebView, navigationResponse r: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
        var dest = dir.appendingPathComponent(name)
        let base = dest.deletingPathExtension().lastPathComponent, ext = dest.pathExtension
        var i = 2
        while FileManager.default.fileExists(atPath: dest.path) {
            dest = dir.appendingPathComponent("\(base) \(i)").appendingPathExtension(ext); i += 1
        }
        downloads[ObjectIdentifier(d)] = dest
        completionHandler(dest)
    }
    func downloadDidFinish(_ d: WKDownload) {
        if let u = downloads.removeValue(forKey: ObjectIdentifier(d)) { NSWorkspace.shared.activateFileViewerSelecting([u]) }
    }
    func download(_ d: WKDownload, didFailWithError e: Error, resumeData: Data?) {
        downloads.removeValue(forKey: ObjectIdentifier(d))
        alert("Download failed", e.localizedDescription)
    }

    // MARK: JavaScript dialogs and file pickers
    func alert(_ title: String, _ text: String) {
        let a = NSAlert(); a.messageText = title; a.informativeText = text; a.runModal()
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = m; a.beginSheetModal(for: window) { _ in completionHandler() }
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert()
        let parts = m.components(separatedBy: "\n\n")
        a.messageText = parts[0]
        a.informativeText = parts.dropFirst().joined(separator: "\n\n")
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window) { r in completionHandler(r == .alertFirstButtonReturn) }
    }
    func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt p: String, defaultText d: String?, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = p
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24)); field.stringValue = d ?? ""
        a.accessoryView = field; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window) { r in completionHandler(r == .alertFirstButtonReturn ? field.stringValue : nil) }
    }
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = p.allowsMultipleSelection
        panel.canChooseDirectories = p.allowsDirectories
        panel.beginSheetModal(for: window) { r in completionHandler(r == .OK ? panel.urls : nil) }
    }

    // MARK: menus (Edit menu is what makes ⌘C / ⌘V / ⌘Z work in text fields)
    func buildMenu() {
        let main = NSMenu()
        func sub(_ title: String, _ items: [NSMenuItem]) {
            let m = NSMenu(title: title); items.forEach(m.addItem)
            let host = NSMenuItem(); host.submenu = m; main.addItem(host)
        }
        func item(_ t: String, _ a: Selector?, _ k: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mods; return i
        }
        sub("Reel Studio", [
            item("About Reel Studio", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
            .separator(),
            item("Open Project Folder", #selector(openFolder), "o", [.command, .shift]),
            item("Open Server Log", #selector(openLog), ""),
            .separator(),
            item("Hide Reel Studio", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            .separator(),
            item("Quit Reel Studio", #selector(NSApplication.terminate(_:)), "q"),
        ])
        sub("Edit", [
            item("Undo", Selector(("undo:")), "z"),
            item("Redo", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("Cut", #selector(NSText.cut(_:)), "x"),
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        sub("View", [
            item("Reload", #selector(reload), "r"),
            item("Open Output Folder", #selector(openOutput), "e", [.command, .shift]),
            .separator(),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        sub("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:)), ""),
        ])
        NSApp.mainMenu = main
    }
    @objc func reload() { web.reload() }
    @objc func openFolder() { NSWorkspace.shared.open(URL(fileURLWithPath: root)) }
    @objc func openOutput() { NSWorkspace.shared.open(URL(fileURLWithPath: root + "/output")) }
    @objc func openLog() { NSWorkspace.shared.open(logURL) }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
