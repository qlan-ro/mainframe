import ApplicationServices
import HelperCore

/// Finds what has the keyboard focus inside the app. Chromium names it only while its app is in
/// front; in the background just the element itself says so, and has to be searched for.
final class Focus {
    private var known: Element?
    private var knownSince: DispatchTime?
    private var missedAt: DispatchTime?

    /// Throws when the window is too large to say that nothing has the focus.
    func look(in app: Element, _ window: Element) throws -> Element? {
        let found = try find(in: app, window)
        if found != known || knownSince == nil { note(found) }
        return found
    }

    /// The same as before keeps the time since when it is there.
    func note(_ element: Element?) {
        if knownSince == nil || element != known { knownSince = .now() }
        known = element
        missedAt = nil
    }

    /// Whether `element` was already there `seconds` ago.
    func isResting(on element: Element?, for seconds: Double) -> Bool {
        known == element && knownSince.map { DispatchTime.now() >= $0 + seconds } ?? false
    }

    private func find(in app: Element, _ window: Element) throws -> Element? {
        if let focused = app.element(kAXFocusedUIElementAttribute) { return focused }
        if let known, known.bool(kAXFocusedAttribute) == true { return known }
        if let missedAt, DispatchTime.now() < missedAt + 0.25 { return nil }
        let found = try Self.search(window)
        missedAt = found == nil ? .now() : nil
        return found
    }

    private static func search(_ window: Element) throws -> Element? {
        let end = DispatchTime.now() + 1
        var next = [window]
        while let element = next.popLast() {
            if DispatchTime.now() > end { throw EngineError.refused(.other) }
            let values = element.read([kAXFocusedAttribute, kAXRoleAttribute, kAXChildrenAttribute])
            let isContainer = [kAXWindowRole, "AXWebArea"].contains(values[1] as? String)
            if values[0] as? Bool == true, !isContainer { return element }
            next += (values[2] as? [AXUIElement] ?? []).reversed().map(Element.init)
        }
        return nil
    }
}

extension Place {
    var focused: Element? { (try? memory.focus.look(in: app, window)) ?? nil }
}
