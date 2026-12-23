import ApplicationServices
import HelperCore

struct SetText {
    let place: Place
    let work: Work

    func run(_ id: String, _ text: String) throws -> Bool {
        let item = try place.item(id)
        let element = item.element
        try place.checkOwn(element)
        try checkOpen(element)
        if element.read(kAXValueAttribute).value as? String == text { return true }
        if element.isSettable(kAXValueAttribute) {
            try work.willPost()
            element.set(kAXValueAttribute, text as CFString)
            if try holds(element, text) { return true }
        }
        return try type(text, into: element)
    }

    /// For fields that ignore a set value: selects everything and types over it.
    private func type(_ text: String, into element: Element) throws -> Bool {
        // A line break typed into a form or a chat may send it.
        if text.contains(where: \.isNewline) { throw EngineError.refused(.notAllowed) }
        let focus = KeyFocus(place: place, work: work)
        guard try focus.move(to: element) else { return false }
        let length = (element.read(kAXValueAttribute).value as? String)?.utf16.count ?? 0
        guard element.select(CFRange(location: 0, length: length)) else { return false }
        let input = AppInput(place.pid)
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
        if element.isSecure || place.app.element(kAXFocusedUIElementAttribute)?.isSecure == true {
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
