import AppKit

/// Tells when the screen is locked or the login goes to the background, and when it comes back.
@MainActor public final class ScreenLock {
    private var observers: [(NotificationCenter, any NSObjectProtocol)] = []

    public init(changed: @escaping @MainActor (_ isLocked: Bool) -> Void) {
        let system = DistributedNotificationCenter.default()
        let workspace = NSWorkspace.shared.notificationCenter
        let events: [(NotificationCenter, String, Bool)] = [
            (system, "com.apple.screenIsLocked", true),
            (system, "com.apple.screenIsUnlocked", false),
            (workspace, NSWorkspace.sessionDidResignActiveNotification.rawValue, true),
            (workspace, NSWorkspace.sessionDidBecomeActiveNotification.rawValue, false),
        ]
        observers = events.map { center, name, isLocked in
            let observer = center.addObserver(forName: .init(name), object: nil, queue: .main) { _ in
                MainActor.assumeIsolated { changed(isLocked) }
            }
            return (center, observer)
        }
    }

    public static var isLocked: Bool {
        let session = CGSessionCopyCurrentDictionary() as? [String: Any] ?? [:]
        return session["CGSSessionScreenIsLocked"] as? Bool ?? false
    }
}
