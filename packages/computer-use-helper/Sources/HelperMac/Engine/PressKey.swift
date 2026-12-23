import ApplicationServices
import HelperCore

struct PressKey {
    let place: Place
    let work: Work

    func run(_ key: String, _ modifiers: Set<Modifier>) throws -> Bool {
        let keymap = DispatchQueue.main.sync { Keymap.current() }
        guard let stroke = keymap.stroke(for: key, modifiers) else { throw EngineError.refused(.notAllowed) }
        try checkFocus(key)
        try KeyFocus(place: place, work: work).settle()
        let isSave = Shortcuts.isSave(key, modifiers)
        let command = modifiers.contains(.command) ? place.memory.command(key, stroke.modifiers, in: place.app) : nil
        let isRisky = try approve(key, modifiers, command)
        try command?.checkAllowed()
        let evidence = try Evidence(place, work: work)
        try checkFocus(key)
        // Asked before the key, which may switch the item off itself.
        let needsFront = command.map { !$0.isEnabled || MenuCommand.isEditing(key, modifiers) } ?? false
        try AppInput(place).press(stroke, work)
        guard let command, needsFront, !isRisky else { return try evidence.isThere(work, isSave: isSave) }
        if try evidence.isThere(work, within: 0.4, isSave: isSave) { return true }
        return try chooseInFront(command, key, isSave: isSave)
    }

    /// A background app keeps its standard commands switched off, or leaves them on and does nothing.
    /// Only for those: any other command may have worked unseen, and must not run twice.
    private func chooseInFront(_ command: MenuCommand, _ key: String, isSave: Bool) throws -> Bool {
        try FrontSwitch.run(place, work) {
            for _ in 0..<40 where !command.isEnabled { try work.pause(0.01) }
            guard command.isEnabled else { return false }
            // Anew: coming to the front changes how a window looks.
            let evidence = try Evidence(place, work: work)
            try checkFocus(key)
            try place.memory.willPost(work, isPress: true)
            command.element.press()
            return try evidence.isThere(work, within: 0.6, isSave: isSave)
        }
    }

    /// Where the key would go: never into a secure field or a file panel. Tab and Escape only leave one.
    private func checkFocus(_ key: String) throws {
        guard let focused = try place.memory.focus.look(in: place.app, place.window) else { return }
        if focused.isSecure, !["tab", "escape"].contains(key) { throw EngineError.refused(.secureField) }
        try place.checkOwn(focused)
    }

    private func approve(_ key: String, _ modifiers: Set<Modifier>, _ command: MenuCommand?) throws -> Bool {
        var label = command?.title ?? ""
        if command == nil, modifiers.contains(.command) {
            label = "Command-" + key.prefix(1).uppercased() + key.dropFirst()
        } else if command == nil, modifiers.isEmpty, let button = pressedBy(key) {
            label = button.label
        }
        let isRisky = Risk.isRisky(label) || Risk.isRisky(key: key, modifiers)
        try work.approve(Subject(label: label.cut, window: place.title), isRisky: isRisky)
        return isRisky
    }

    /// The button a plain key presses: Return the window's default one, Space the focused one.
    private func pressedBy(_ key: String) -> Item? {
        let focused = place.focused.flatMap(ElementReader.item)
        switch key {
        case "space": return focused
        case "return":
            if focused?.role == "button" { return focused }
            return place.window.element(kAXDefaultButtonAttribute).flatMap(ElementReader.item)
        default: return nil
        }
    }
}

/// An item of the app's menus.
struct MenuCommand {
    let element: Element

    init(_ element: Element) { self.element = element }

    var title: String { element.string(kAXTitleAttribute) }
    var isEnabled: Bool { element.bool(kAXEnabledAttribute) == true }

    static func isEditing(_ key: String, _ modifiers: Set<Modifier>) -> Bool {
        key == "a" && modifiers == [.command] || key == "z" && modifiers.subtracting([.shift]) == [.command]
    }

    /// The item with this shortcut in the app's menu bar.
    static func find(_ key: String, _ modifiers: Set<Modifier>, in app: Element) -> MenuCommand? {
        guard let bar = app.element(kAXMenuBarAttribute) else { return nil }
        var next = bar.children
        while let element = next.popLast() {
            let values = element.read(shortcutAttributes + [kAXChildrenAttribute])
            if let shortcut = shortcut(values), matches(shortcut, key, modifiers) { return MenuCommand(element) }
            next += (values[2] as? [AXUIElement] ?? []).map(Element.init)
        }
        return nil
    }

    static func matches(
        _ shortcut: (key: String, modifiers: Set<Modifier>), _ key: String, _ modifiers: Set<Modifier>
    ) -> Bool {
        guard shortcut.key.lowercased() == key.lowercased() else { return false }
        // Shift may be there only to make the character, as in Command-Plus.
        let isLetter = key.count == 1 && key.first?.isLetter == true
        let ignored: Set<Modifier> = isLetter ? [] : [.shift]
        return shortcut.modifiers.subtracting(ignored) == modifiers.subtracting(ignored)
    }

    /// An item with a shortcut that is refused as a key is refused as an item too.
    func checkAllowed() throws {
        if let shortcut, Shortcuts.isRefused(shortcut.key, shortcut.modifiers) { throw EngineError.refused(.notAllowed) }
    }

    var isSave: Bool { shortcut.map { Shortcuts.isSave($0.key, $0.modifiers) } ?? false }

    func has(_ key: String, _ modifiers: Set<Modifier>) -> Bool {
        shortcut.map { Self.matches($0, key, modifiers) } ?? false
    }

    private static let shortcutAttributes = [kAXMenuItemCmdCharAttribute, kAXMenuItemCmdModifiersAttribute]

    private var shortcut: (key: String, modifiers: Set<Modifier>)? {
        Self.shortcut(element.read(Self.shortcutAttributes))
    }

    private static func shortcut(_ values: [Any?]) -> (key: String, modifiers: Set<Modifier>)? {
        guard let key = values[0] as? String, !key.isEmpty else { return nil }
        // The menu shows letters as capitals, whatever Shift does.
        return (key == " " ? "space" : key.lowercased(), modifiers(values[1] as? Int ?? 0))
    }

    static func modifiers(_ bits: Int) -> Set<Modifier> {
        var modifiers: Set<Modifier> = bits & 8 == 0 ? [.command] : []
        if bits & 1 != 0 { modifiers.insert(.shift) }
        if bits & 2 != 0 { modifiers.insert(.option) }
        if bits & 4 != 0 { modifiers.insert(.control) }
        return modifiers
    }
}
