/// Something a key may reach: the control with the focus, a default button or a menu command.
public struct KeyTarget: Equatable, Sendable {
    public enum Kind: Sendable {
        /// A button, a link and the like, which the key presses.
        case pressed
        /// A box to tick. In a web form, Return on one sends the form.
        case choice
        /// A text of several lines that fills a good part of its window, so Return adds a line.
        case editor
        /// Any other text: Return may send it.
        case field
        case search
        /// A browser's address field with a plain web address or words to search for.
        case address
        case other
        /// Something has the focus, and it can't be told what.
        case unknown
    }

    public let kind: Kind
    public let label: String
    public let element: String
    public let isInPage: Bool

    public init(_ kind: Kind, label: String = "", element: String = "", isInPage: Bool = false) {
        self.kind = kind
        self.label = label
        self.element = element
        self.isInPage = isInPage
    }

    var isText: Bool { [.editor, .field, .search, .address].contains(kind) }
    var isRisky: Bool { Risk.isRisky(label) }
}

/// What a key is about to do, in words for the person.
public struct KeyEffect: Equatable, Sendable {
    public let label: String
    public let element: String
    public let isRisky: Bool
}

/// Everything that decides what a key does in the app.
public struct KeySituation: Sendable {
    /// The menu item with this shortcut.
    public var command: KeyTarget?
    public var focus: KeyTarget?
    /// What Return presses in a window or its open sheet.
    public var defaultButton: KeyTarget?
    public var hasPage: Bool

    public init(command: KeyTarget? = nil, focus: KeyTarget? = nil, defaultButton: KeyTarget? = nil, hasPage: Bool = false) {
        self.command = command
        self.focus = focus
        self.defaultButton = defaultButton
        self.hasPage = hasPage
    }

    public func effect(of pressed: String, _ modifiers: Set<Modifier>) -> KeyEffect {
        let key = Self.meaning(pressed, modifiers)
        if modifiers.contains(.command) || command != nil {
            let isRisky = command?.isRisky == true || Risk.isRisky(key: key, modifiers)
            let name = "Command-" + key.prefix(1).uppercased() + key.dropFirst()
            return KeyEffect(label: command?.label ?? name, element: (command ?? focus)?.element ?? "", isRisky: isRisky)
        }
        switch key {
        case "return": return effectOfReturn(modifiers)
        case "space":
            guard let focus, !focus.isText else { return harmless }
            return focus.kind == .unknown ? asks("Space") : effect(of: focus)
        case "delete", "forwardDelete": return focus?.isText == true ? harmless : asks("Delete")
        default: return harmless
        }
    }

    /// Whether the key can press, send or delete at all, so that it is worth looking what it reaches.
    public static func matters(_ key: String, _ modifiers: Set<Modifier>) -> Bool {
        ["return", "space", "delete", "forwardDelete"].contains(meaning(key, modifiers))
    }

    private func effectOfReturn(_ modifiers: Set<Modifier>) -> KeyEffect {
        let isPress = [.pressed, .choice].contains(focus?.kind)
        let pressed = [isPress ? focus : nil, focus?.isInPage == true ? nil : defaultButton].compactMap(\.self)
        if let risky = pressed.first(where: \.isRisky) { return effect(of: risky) }
        let maySend: Bool =
            switch focus?.kind {
            case .unknown: true
            case .editor: !modifiers.isSubset(of: [.shift, .option])
            case .field: focus?.isInPage == true || defaultButton == nil
            case .choice, .other: focus?.isInPage == true
            case .pressed, .search, .address: false
            case nil: hasPage && defaultButton == nil
            }
        return maySend ? asks("Return") : harmless
    }

    private var harmless: KeyEffect { KeyEffect(label: "", element: "", isRisky: false) }

    private func effect(of target: KeyTarget) -> KeyEffect {
        KeyEffect(label: target.label, element: target.element, isRisky: target.isRisky)
    }

    private func asks(_ key: String) -> KeyEffect {
        let place = focus.map { $0.label.isEmpty ? "" : " in " + $0.label } ?? ""
        return KeyEffect(label: key + place, element: focus?.element ?? "", isRisky: true)
    }

    /// Every Mac text field takes these for the keys they stood for on a terminal.
    private static func meaning(_ key: String, _ modifiers: Set<Modifier>) -> String {
        guard modifiers.contains(.control), !modifiers.contains(.command) else { return key }
        let known = ["m": "return", "j": "return", "o": "return", "h": "delete", "d": "forwardDelete"]
        return known[key.lowercased()] ?? key
    }

    /// Whether a browser only goes to a web page with this. "javascript:" runs in the page instead.
    public static func isPlainAddress(_ text: String) -> Bool {
        let text = text.drop { $0.isWhitespace }
        guard let colon = text.firstIndex(of: ":") else { return true }
        let scheme = text[..<colon].lowercased()
        guard scheme.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || "+-.".contains($0)) }) else { return true }
        // The colon before a port.
        let isHost = scheme == "localhost" || scheme.contains(".")
        return ["http", "https"].contains(scheme) || isHost && text[colon...].dropFirst().first?.isNumber == true
    }
}
