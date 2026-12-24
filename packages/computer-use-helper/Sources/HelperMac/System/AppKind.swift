import Foundation

/// What an app declares about itself. A list of bundle IDs misses the terminal or the password
/// manager that came out last week. Of a browser the person is told what allowing it means.
struct AppKind {
    let plist: [String: Any]
    /// The extension points the app's own extensions serve.
    let extensionPoints: Set<String>
    /// macOS lists it among the apps for web links.
    let isListedForWeb: Bool

    private static let shellTypes: Set<String> = [
        "public.unix-executable", "public.shell-script", "com.apple.terminal.shell-script", "command", "tool", "sh", "zsh",
    ]
    private static let passwordExtension = "com.apple.authentication-services-credential-provider-ui"

    var isBlocked: Bool { isTerminal || isPasswordManager }
    var isBrowser: Bool { isListedForWeb || !schemes.isDisjoint(with: ["http", "https"]) }
    private var isTerminal: Bool { !schemes.isDisjoint(with: ["ssh", "telnet", "x-man-page"]) || opensShellFiles }
    private var isPasswordManager: Bool {
        // A browser may bring its own password store along.
        !isBrowser && (schemes.contains("otpauth") || extensionPoints.contains(Self.passwordExtension))
    }

    private var schemes: Set<String> {
        let types = plist["CFBundleURLTypes"] as? [[String: Any]] ?? []
        return Set(types.flatMap { $0["CFBundleURLSchemes"] as? [String] ?? [] }.map { $0.lowercased() })
    }

    /// The role alone isn't enough: apps give it to files of their own as well.
    private var opensShellFiles: Bool {
        let types = plist["CFBundleDocumentTypes"] as? [[String: Any]] ?? []
        return types.contains { type in
            let names = [type["LSItemContentTypes"], type["CFBundleTypeExtensions"]].flatMap { $0 as? [String] ?? [] }
            return type["CFBundleTypeRole"] as? String == "Shell" && !Self.shellTypes.isDisjoint(with: names)
        }
    }
}

extension AppKind {
    /// `webApps` are the paths macOS lists for web links.
    init(_ plist: [String: Any], of app: URL, webApps: Set<String>) {
        self.plist = plist
        extensionPoints = Self.extensionPoints(in: app)
        isListedForWeb = webApps.contains(app.resolvingSymlinksInPath().path)
    }

    private static func extensionPoints(in app: URL) -> Set<String> {
        let folders = ["Contents/PlugIns", "Contents/Extensions"].map { app.appending(path: $0) }
        let extensions = folders.flatMap {
            (try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil)) ?? []
        }
        let points = extensions.filter { $0.pathExtension == "appex" }.flatMap { url in
            let plist = url.infoPlist ?? [:]
            let old = plist["NSExtension"] as? [String: Any]
            let new = plist["EXAppExtensionAttributes"] as? [String: Any]
            return [old?["NSExtensionPointIdentifier"], new?["EXExtensionPointIdentifier"]].compactMap { $0 as? String }
        }
        return Set(points)
    }
}

extension URL {
    /// The Info.plist of the app that is here now. `Bundle` would keep the first one it read.
    var infoPlist: [String: Any]? {
        CFBundleCopyInfoDictionaryInDirectory(self as CFURL) as? [String: Any]
    }
}
