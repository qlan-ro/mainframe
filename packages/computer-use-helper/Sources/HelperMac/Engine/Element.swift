import ApplicationServices
import Foundation

/// An element of another app. Reading one asks that app and can take until the timeout.
struct Element: @unchecked Sendable, Hashable {
    let ref: AXUIElement

    static func == (one: Element, other: Element) -> Bool { CFEqual(one.ref, other.ref) }

    func hash(into hasher: inout Hasher) { hasher.combine(CFHash(ref)) }

    static func app(_ pid: pid_t) -> Element {
        let app = Element(ref: AXUIElementCreateApplication(pid))
        AXUIElementSetMessagingTimeout(app.ref, 1)
        return app
    }

    func read(_ name: String) -> (value: Any?, error: AXError) {
        var value: CFTypeRef?
        let error = AXUIElementCopyAttributeValue(ref, name as CFString, &value)
        return (value, error)
    }

    /// Several at once, in one round trip. What is missing is `nil`.
    func read(_ names: [String]) -> [Any?] {
        var values: CFArray?
        let error = AXUIElementCopyMultipleAttributeValues(ref, names as CFArray, [], &values)
        guard error == .success, let values = values as? [Any], values.count == names.count else {
            return names.map { _ in nil }
        }
        return values.map { value in
            let object = value as CFTypeRef
            let isError = CFGetTypeID(object) == AXValueGetTypeID() && AXValueGetType(object as! AXValue) == .axError
            return isError || object is NSNull ? nil : value
        }
    }

    func string(_ name: String) -> String { read(name).value as? String ?? "" }
    func bool(_ name: String) -> Bool? { read(name).value as? Bool }
    func number(_ name: String) -> Double? { read(name).value as? Double }
    func elements(_ name: String) -> [Element] { (read(name).value as? [AXUIElement] ?? []).map(Element.init) }

    func element(_ name: String) -> Element? { Self.element(read(name).value) }

    static func element(_ value: Any?) -> Element? {
        guard let value = value as CFTypeRef?, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
        return Element(ref: value as! AXUIElement)
    }

    var role: String { string(kAXRoleAttribute) }
    var children: [Element] { elements(kAXChildrenAttribute) }
    var pid: pid_t {
        var pid: pid_t = 0
        AXUIElementGetPid(ref, &pid)
        return pid
    }

    var frame: CGRect? {
        let values = read([kAXPositionAttribute, kAXSizeAttribute])
        return Self.frame(position: values[0], size: values[1])
    }

    static func frame(position: Any?, size: Any?) -> CGRect? {
        guard let position = position as CFTypeRef?, CFGetTypeID(position) == AXValueGetTypeID(),
            let size = size as CFTypeRef?, CFGetTypeID(size) == AXValueGetTypeID()
        else { return nil }
        var frame = CGRect.zero
        let isRead = AXValueGetValue(position as! AXValue, .cgPoint, &frame.origin)
            && AXValueGetValue(size as! AXValue, .cgSize, &frame.size)
        return isRead ? frame : nil
    }

    var isSecure: Bool { string(kAXSubroleAttribute) == kAXSecureTextFieldSubrole }

    var actions: [String] {
        var names: CFArray?
        AXUIElementCopyActionNames(ref, &names)
        return names as? [String] ?? []
    }

    func isSettable(_ name: String) -> Bool {
        var settable: DarwinBoolean = false
        return AXUIElementIsAttributeSettable(ref, name as CFString, &settable) == .success && settable.boolValue
    }

    @discardableResult func set(_ name: String, _ value: CFTypeRef) -> Bool {
        AXUIElementSetAttributeValue(ref, name as CFString, value) == .success
    }

    @discardableResult func press() -> AXError { AXUIElementPerformAction(ref, kAXPressAction as CFString) }

    /// This element or the nearest one around it that `matches`.
    func enclosing(limit: Int = 12, _ matches: (Element) -> Bool) -> Element? {
        var element: Element? = self
        for _ in 0..<limit {
            guard let current = element else { return nil }
            if matches(current) { return current }
            element = current.element(kAXParentAttribute)
        }
        return nil
    }
}
