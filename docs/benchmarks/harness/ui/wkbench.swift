// Minimal WKWebView harness for the session-open benchmark.
// Loads the production UI bundle from a loopback URL into a 1280x720 web view with a non-persistent
// data store, injects inpage.js at document start, and relays script messages to stdout.
// Commands arrive on stdin, one JSON object per line: load, reload, eval, quit.
// It never launches or touches the Mainframe app, its web view storage, or the Keychain.
import AppKit
import WebKit

final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    var web: WKWebView!
    func out(_ object: [String: Any]) {
        if let data = try? JSONSerialization.data(withJSONObject: object), let text = String(data: data, encoding: .utf8) {
            FileHandle.standardOutput.write((text + "\n").data(using: .utf8)!)
        }
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if let text = message.body as? String { out(["msg": text]) }
    }
    func handle(_ line: String) {
        guard let data = line.data(using: .utf8),
              let command = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let name = command["cmd"] as? String else { return }
        switch name {
        case "load":
            if let text = command["url"] as? String, let url = URL(string: text) { web.load(URLRequest(url: url)) }
        case "reload":
            web.reload()
        case "eval":
            let id = command["id"] as? Int ?? 0
            web.evaluateJavaScript(command["js"] as? String ?? "") { value, error in
                if let error = error { self.out(["ack": id, "error": error.localizedDescription]) }
                else if let value = value, JSONSerialization.isValidJSONObject([value]) { self.out(["ack": id, "value": value]) }
                else { self.out(["ack": id]) }
            }
        case "quit":
            exit(0)
        default:
            break
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let bridge = Bridge()
let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
let script = (try? String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)) ?? ""
config.userContentController.addUserScript(WKUserScript(source: script + "\nwindow.__bench.small='bench-small';", injectionTime: .atDocumentStart, forMainFrameOnly: true))
config.userContentController.add(bridge, name: "bench")
let frame = NSRect(x: 80, y: 120, width: 1280, height: 720)
let window = NSWindow(contentRect: frame, styleMask: [.titled], backing: .buffered, defer: false)
window.title = "Mainframe session-open benchmark (WKWebView)"
let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 720), configuration: config)
web.navigationDelegate = bridge
bridge.web = web
window.contentView = web
window.level = .floating
window.orderFrontRegardless()

let input = FileHandle.standardInput
var pending = Data()
input.readabilityHandler = { handle in
    let chunk = handle.availableData
    if chunk.isEmpty { exit(0) }
    pending.append(chunk)
    while let at = pending.firstIndex(of: 10) {
        let line = String(data: pending.subdata(in: pending.startIndex..<at), encoding: .utf8) ?? ""
        pending.removeSubrange(pending.startIndex...at)
        DispatchQueue.main.async { bridge.handle(line) }
    }
}
DispatchQueue.main.async {
    let scale = window.backingScaleFactor
    let hz = window.screen?.maximumFramesPerSecond ?? 0
    bridge.out(["ready": true, "scale": scale, "screenHz": hz, "occluded": !window.occlusionState.contains(.visible)])
}
app.run()
