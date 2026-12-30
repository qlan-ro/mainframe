import ApplicationServices
import HelperCore

struct SetText {
    let place: Place
    let work: Work

    func run(_ id: String, _ text: String) throws -> Bool {
        let item = try place.item(id)
        let element = item.element
        try place.checkOwn(element)
        if element.isSecure { throw EngineError.refused(.secureField) }
        if element.read(kAXValueAttribute).value as? String == text { return true }
        let focus = KeyFocus(place: place, work: work)
        let isFocused = try focus.move(to: element)
        // WebKit puts a set value into the field that has the focus, whichever was meant.
        if !isFocused, element.enclosing(limit: 100, { $0.role == "AXWebArea" }) != nil { return false }
        try checkOpen(element)
        if element.isSettable(kAXValueAttribute) {
            try place.memory.willPost(work)
            element.set(kAXValueAttribute, text as CFString)
            if try holds(element, text) { return true }
        }
        return isFocused ? try type(text, into: element, focus) : false
    }

    /// For fields that ignore a set value: selects everything and types over it.
    private func type(_ text: String, into element: Element, _ focus: KeyFocus) throws -> Bool {
        // A line break typed into a form or a chat may send it.
        if text.contains(where: \.isNewline) { throw EngineError.refused(.notAllowed) }
        let length = (element.read(kAXValueAttribute).value as? String)?.utf16.count ?? 0
        guard element.select(CFRange(location: 0, length: length)) else { return false }
        let input = AppInput(place)
        if text.isEmpty {
            try input.press(Stroke(code: 51, modifiers: []), work)
        } else {
            try input.type(text, work) {
                try checkOpen(element)
                guard focus.isOn(element) else { throw EngineError.refused(.elementGone) }
            }
        }
        return try holds(element, text)
    }

    private func checkOpen(_ element: Element) throws {
        if element.isSecure || place.focused?.isSecure == true {
            throw EngineError.refused(.secureField)
        }
    }

    private func holds(_ element: Element, _ text: String) throws -> Bool {
        for _ in 0..<15 {
            if element.read(kAXValueAttribute).value as? String ?? "" == text { return true }
            try work.pause(0.02)
        }
        return false
    }
}
