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
            try work.willPost()
            element.set(kAXFocusedAttribute, kCFBooleanTrue)
            guard try wait(0.3, until: { isOn(element) }) else { continue }
            if try !wait(0.2, until: { !isOn(element) }) { return true }
        }
        return false
    }

    /// Waits until the focus rests, wherever it is.
    func settle() throws {
        guard try takeMain() else { throw EngineError.refused(.windowChanged) }
        var last = place.app.element(kAXFocusedUIElementAttribute)
        for _ in 0..<4 {
            let moved = try wait(0.2) { place.app.element(kAXFocusedUIElementAttribute) != last }
            if !moved { return }
            last = place.app.element(kAXFocusedUIElementAttribute)
        }
        throw EngineError.refused(.elementGone)
    }

    func isOn(_ element: Element) -> Bool {
        element.bool(kAXFocusedAttribute) == true || place.app.element(kAXFocusedUIElementAttribute) == element
    }

    private func takeMain() throws -> Bool {
        if place.window.bool(kAXMainAttribute) == true { return true }
        try work.willPost()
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
