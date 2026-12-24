import ApplicationServices
import HelperCore

/// Where the app's keys go. Posted keys reach the process, and there the focused control of its
/// main window, so both have to be right before a key and stay right between two.
struct KeyFocus {
    let place: Place
    let work: Work

    /// Moves the app's own focus, without bringing the app forward. Some apps move it once more
    /// shortly after a press, so it has to hold.
    func move(to element: Element) throws -> Bool {
        guard try takeMain() else { return false }
        for _ in 0..<3 {
            try place.memory.willPost(work)
            let isSet = try FrontSwitch.undoing(place, work) {
                element.set(kAXFocusedAttribute, kCFBooleanTrue)
                return try wait(0.3) { isOn(element) }
            }
            guard isSet else { continue }
            if try !wait(place.memory.focusHold, until: { !isOn(element) }) { return true }
        }
        return false
    }

    /// Waits until the focus has rested for a moment, wherever it is. After a pause it already has.
    func settle() throws {
        guard try takeMain() else { throw EngineError.refused(.windowChanged) }
        let memory = place.memory
        let end = DispatchTime.now() + 0.8
        while true {
            let isQuiet = DispatchTime.now() >= max(memory.actedAt, memory.signals.lastFocus) + 0.2
            if memory.focus.isResting(on: place.focused, for: 0.2), isQuiet { return }
            guard DispatchTime.now() < end else { throw EngineError.refused(.elementGone) }
            try work.pause(0.01)
        }
    }

    func isOn(_ element: Element) -> Bool {
        element.bool(kAXFocusedAttribute) == true || place.app.element(kAXFocusedUIElementAttribute) == element
    }

    private func takeMain() throws -> Bool {
        if place.window.bool(kAXMainAttribute) == true { return true }
        try place.memory.willPost(work)
        place.window.set(kAXMainAttribute, kCFBooleanTrue)
        return try wait(0.5) { place.window.bool(kAXMainAttribute) == true }
    }

    private func wait(_ seconds: Double, until isTrue: () -> Bool) throws -> Bool {
        let end = DispatchTime.now() + seconds
        repeat {
            if isTrue() { return true }
            try work.pause(0.01)
        } while DispatchTime.now() < end
        return isTrue()
    }
}
