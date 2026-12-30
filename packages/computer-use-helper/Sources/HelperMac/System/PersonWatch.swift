import AppKit
import HelperCore

/// Notices the person's own mouse and keyboard in the approved app.
@MainActor public final class PersonWatch {
    public typealias Acted = @MainActor (_ pid: pid_t, _ isHolding: Bool) -> Void

    public var acted: Acted?
    private var tap: CFMachPort?
    private var source: CFRunLoopSource?

    public init() {}

    public var isWatching: Bool { tap.map { CGEvent.tapIsEnabled(tap: $0) } ?? false }

    /// Only with the control permission: without it macOS would ask the person for another one. Safe
    /// to call again.
    @discardableResult public func start() -> Bool {
        guard AXIsProcessTrusted() else { return false }
        if isWatching { return true }
        stop()
        let types: [CGEventType] = [
            .leftMouseDown, .leftMouseUp, .leftMouseDragged, .rightMouseDown, .rightMouseUp, .rightMouseDragged,
            .otherMouseDown, .otherMouseUp, .otherMouseDragged, .scrollWheel, .keyDown,
        ]
        let mask = types.reduce(CGEventMask(0)) { $0 | 1 << $1.rawValue }
        let me = Unmanaged.passUnretained(self).toOpaque()
        tap = CGEvent.tapCreate(
            tap: .cgAnnotatedSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask,
            callback: { _, type, event, me in
                if let me {
                    let watch = Unmanaged<PersonWatch>.fromOpaque(me).takeUnretainedValue()
                    // The tap runs on the main run loop.
                    MainActor.assumeIsolated { watch.saw(type, event) }
                }
                return Unmanaged.passUnretained(event)
            }, userInfo: me)
        guard let tap else { return false }
        source = CFMachPortCreateRunLoopSource(nil, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        return isWatching
    }

    public func stop() {
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        if let tap { CFMachPortInvalidate(tap) }
        source = nil
        tap = nil
    }

    private func saw(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
            return
        }
        guard Hardware.made(event), let pid = Self.target(of: type, event) else { return }
        let holding: [CGEventType] = [
            .leftMouseDown, .leftMouseDragged, .rightMouseDown, .rightMouseDragged, .otherMouseDown, .otherMouseDragged,
        ]
        acted?(pid, holding.contains(type))
    }

    /// The process macOS is about to give the event to.
    private static func target(of type: CGEventType, _ event: CGEvent) -> pid_t? {
        let pid = pid_t(truncatingIfNeeded: event.getIntegerValueField(.eventTargetUnixProcessID))
        if pid > 0 { return pid }
        if type == .keyDown { return NSWorkspace.shared.frontmostApplication?.processIdentifier }
        return ScreenWindow.top(at: event.location, in: ScreenWindow.onScreen())?.pid
    }
}
