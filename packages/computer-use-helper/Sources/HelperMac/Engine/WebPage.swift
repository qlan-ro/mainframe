import ApplicationServices
import Foundation
import HelperCore

/// Apps built on a browser engine describe their page only once somebody asks, and a moment later.
enum WebPage {
    /// Electron's own switch. Other apps answer that they don't know it.
    @discardableResult static func request(from app: Element) -> Bool {
        app.set("AXManualAccessibility", kCFBooleanTrue)
    }

    /// Chrome keeps quiet about which boxes are ticked until a screen reader says that it is there.
    /// False when one already did.
    @discardableResult static func setFullDescription(of app: Element, isOn: Bool) -> Bool {
        guard app.bool(fullDescription) == !isOn else { return false }
        app.set(fullDescription, isOn as CFBoolean)
        return app.bool(fullDescription) == isOn
    }

    static func isChromium(_ element: Element) -> Bool { element.read(chromiumId).value != nil }

    /// Whether the program at `executable` is a browser made from Chromium: its framework has a helper
    /// that draws the pages.
    static func isChromium(executable: String) -> Bool {
        let contents = URL(filePath: executable).deletingLastPathComponent().deletingLastPathComponent()
        let files = FileManager.default
        func names(_ folder: URL) -> [String] { (try? files.contentsOfDirectory(atPath: folder.path(percentEncoded: false))) ?? [] }
        let frameworks = contents.appending(path: "Frameworks")
        return names(frameworks).filter { $0.hasSuffix(".framework") }.contains { name in
            names(frameworks.appending(path: name).appending(path: "Helpers")).contains { $0.hasSuffix("Helper (Renderer).app") }
        }
    }

    private static let chromiumId = "ChromeAXNodeId"

    private static let fullDescription = "AXEnhancedUserInterface"
}
