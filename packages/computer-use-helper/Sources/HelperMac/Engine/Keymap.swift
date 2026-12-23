import Carbon.HIToolbox
import CoreGraphics
import HelperCore

struct Stroke: Equatable, Sendable {
    let code: CGKeyCode
    let modifiers: Set<Modifier>

    var flags: CGEventFlags {
        let flags: [Modifier: CGEventFlags] = [
            .command: .maskCommand, .shift: .maskShift, .option: .maskAlternate, .control: .maskControl,
        ]
        return modifiers.reduce(into: []) { $0.formUnion(flags[$1] ?? []) }
    }
}

/// Which key makes which character in the current keyboard layout.
struct Keymap: Sendable {
    private let characters: [String: Stroke]
    /// With Command held, layouts such as Russian make Latin letters.
    private let commands: [String: Stroke]

    private static let named: [String: Int] = [
        "return": kVK_Return, "tab": kVK_Tab, "space": kVK_Space, "escape": kVK_Escape, "delete": kVK_Delete,
        "forwardDelete": kVK_ForwardDelete, "up": kVK_UpArrow, "down": kVK_DownArrow, "left": kVK_LeftArrow,
        "right": kVK_RightArrow, "home": kVK_Home, "end": kVK_End, "pageUp": kVK_PageUp, "pageDown": kVK_PageDown,
        "help": kVK_Help,
    ]

    /// The text input functions work on the main thread only.
    @MainActor static func current() -> Keymap {
        guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue() else { return Keymap(layout: nil) }
        return Keymap(source)
    }

    @MainActor init(_ source: TISInputSource) {
        let property = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData)
        self.init(layout: property.map { Unmanaged<CFData>.fromOpaque($0).takeUnretainedValue() as Data })
    }

    init(layout: Data?) {
        characters = Self.characters(in: layout, state: 0)
        commands = Self.characters(in: layout, state: cmdKey)
    }

    private static func characters(in layout: Data?, state: Int) -> [String: Stroke] {
        var characters: [String: Stroke] = [:]
        // The plainest way to a character wins.
        for modifiers in [[], [.shift], [.option], [.shift, .option]] as [Set<Modifier>] {
            for code in 0..<UInt16(128) where !Self.isKeypad(code) {
                guard let layout, let text = Self.character(code, modifiers, state, in: layout) else { continue }
                if characters[text] == nil { characters[text] = Stroke(code: code, modifiers: modifiers) }
            }
        }
        return characters
    }

    /// `nil` for a character the layout doesn't have.
    func stroke(for key: String, _ modifiers: Set<Modifier>) -> Stroke? {
        if let code = Self.named[key] { return Stroke(code: CGKeyCode(code), modifiers: modifiers) }
        let known = modifiers.contains(.command) ? commands[key] ?? characters[key] : characters[key]
        return known.map { Stroke(code: $0.code, modifiers: $0.modifiers.union(modifiers)) }
    }

    private static func isKeypad(_ code: UInt16) -> Bool { (65...92).contains(code) }

    private static func character(_ code: UInt16, _ modifiers: Set<Modifier>, _ held: Int, in layout: Data) -> String? {
        let state = held | (modifiers.contains(.shift) ? shiftKey : 0) | (modifiers.contains(.option) ? optionKey : 0)
        var dead: UInt32 = 0
        var length = 0
        var text = [UniChar](repeating: 0, count: 4)
        let error = layout.withUnsafeBytes { bytes in
            guard let keys = bytes.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return OSStatus(-1) }
            return UCKeyTranslate(
                keys, code, UInt16(kUCKeyActionDown), UInt32(state >> 8), UInt32(LMGetKbdType()), 0, &dead, text.count,
                &length, &text)
        }
        // A dead key makes nothing until the next one.
        guard error == noErr, dead == 0, length == 1 else { return nil }
        return String(utf16CodeUnits: text, count: 1)
    }
}
