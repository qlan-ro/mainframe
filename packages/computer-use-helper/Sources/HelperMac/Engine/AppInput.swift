import CoreGraphics
import HelperCore

/// Events posted to one app, never to the system. So no key or button is ever down for the Mac.
struct AppInput {
    let pid: pid_t
    private let source: CGEventSource?

    init(_ pid: pid_t) {
        self.pid = pid
        source = CGEventSource(stateID: .privateState)
        source?.userData = Hardware.ownMark
    }

    func press(_ stroke: Stroke, _ work: Work) throws {
        try hold(down: key(stroke, isDown: true), up: key(stroke, isDown: false), work)
    }

    func click(at point: CGPoint, in window: CGWindowID, _ work: Work) throws {
        func event(_ type: CGEventType) throws -> CGEvent {
            let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: .left)
            guard let event else { throw EngineError.refused(.other) }
            event.setIntegerValueField(.mouseEventClickState, value: 1)
            event.setIntegerValueField(.mouseEventWindowUnderMousePointer, value: Int64(window))
            event.setIntegerValueField(.mouseEventWindowUnderMousePointerThatCanHandleThisEvent, value: Int64(window))
            return event
        }
        try hold(down: event(.leftMouseDown), up: event(.leftMouseUp), work)
    }

    /// Text, whatever keys the layout has. An event carries at most 20 UTF-16 units.
    func type(_ text: String, _ work: Work, before each: () throws -> Void) throws {
        var units: [UniChar] = []
        func post() throws {
            guard !units.isEmpty else { return }
            try each()
            let down = try key(Stroke(code: 0, modifiers: []), isDown: true)
            let up = try key(Stroke(code: 0, modifiers: []), isDown: false)
            for event in [down, up] { event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units) }
            try hold(down: down, up: up, work)
            units = []
        }
        for character in text {
            if units.count + character.utf16.count > 20 { try post() }
            units += Array(character.utf16)
        }
        try post()
    }

    /// In points. Positive shows what is further down and further right.
    func scroll(dx: CGFloat, dy: CGFloat, at point: CGPoint, _ work: Work) throws {
        let event = CGEvent(
            scrollWheelEvent2Source: source, units: .pixel, wheelCount: 2, wheel1: -Int32(dy.rounded()),
            wheel2: -Int32(dx.rounded()), wheel3: 0)
        guard let event else { throw EngineError.refused(.other) }
        event.location = point
        try work.willPost()
        event.postToPid(pid)
    }

    private func key(_ stroke: Stroke, isDown: Bool) throws -> CGEvent {
        guard let event = CGEvent(keyboardEventSource: source, virtualKey: stroke.code, keyDown: isDown) else {
            throw EngineError.refused(.other)
        }
        event.flags = stroke.flags
        return event
    }

    private func hold(down: CGEvent, up: CGEvent, _ work: Work) throws {
        nonisolated(unsafe) let up = up
        let pid = pid
        try work.willPost()
        HeldInput.shared.hold(press: { down.postToPid(pid) }, release: { up.postToPid(pid) }, during: { usleep(8_000) })
    }
}
