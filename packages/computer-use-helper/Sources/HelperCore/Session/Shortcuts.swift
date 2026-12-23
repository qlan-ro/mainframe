public enum Shortcuts {
    static let named: Set<String> = [
        "return", "tab", "space", "escape", "delete", "forwardDelete", "up", "down", "left", "right",
        "home", "end", "pageUp", "pageDown", "help",
    ]

    private static let refused: Set<String> = ["c", "x", "v", "o", "s", "p", "q", "tab", "space"]

    /// A named key, or one printable ASCII character.
    public static func isKey(_ key: String) -> Bool {
        if named.contains(key) { return true }
        let scalars = key.unicodeScalars
        return scalars.count == 1 && scalars.allSatisfy { ("!"..."~").contains($0) }
    }

    /// Command with these reaches past the app, whatever other modifiers it has: the clipboard, a
    /// file or print dialog, the app's end, or the other apps.
    public static func isRefused(_ key: String, _ modifiers: Set<Modifier>) -> Bool {
        modifiers.contains(.command) && refused.contains(key.lowercased())
    }
}
