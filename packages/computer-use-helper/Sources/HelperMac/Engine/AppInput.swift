import CoreGraphics
import HelperCore

/// Events posted to one app, never to the system. So no key or button is ever down for the Mac.
struct AppInput {
    private let place: Place
    private let source: CGEventSource?

    init(_ place: Place) {
        self.place = place
        source = CGEventSource(stateID: .privateState)
        source?.userData = Hardware.ownMark
    }

    func press(_ stroke: Stroke, _ work: Work) throws {
        try hold(down: key(stroke, isDown: true), up: key(stroke, isDown: false), isPress: true, work)
    }

    /// Text, whatever keys the layout has. One character at a time, so none lands elsewhere when the
    /// focus moves.
    func type(_ text: String, _ work: Work, before each: () throws -> Void) throws {
        for character in text {
            try each()
            let units = Array(character.utf16)
            let events = try [true, false].map { try key(Stroke(code: 0, modifiers: []), isDown: $0) }
            for event in events { event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units) }
            try hold(down: events[0], up: events[1], isPress: false, work)
        }
    }

    private func key(_ stroke: Stroke, isDown: Bool) throws -> CGEvent {
        guard let event = CGEvent(keyboardEventSource: source, virtualKey: stroke.code, keyDown: isDown) else {
            throw EngineError.refused(.other)
        }
        event.flags = stroke.flags
        return event
    }

    private func hold(down: CGEvent, up: CGEvent, isPress: Bool, _ work: Work) throws {
        nonisolated(unsafe) let up = up
        let pid = place.pid
        try place.memory.willPost(work, isPress: isPress)
        HeldInput.shared.hold(press: { down.postToPid(pid) }, release: { up.postToPid(pid) }, during: { usleep(8_000) })
    }
}
