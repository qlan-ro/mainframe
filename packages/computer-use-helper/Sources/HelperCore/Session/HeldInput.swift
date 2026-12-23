import Foundation

/// Keys and buttons the helper pressed in an app and hasn't released yet. Input goes to the app
/// only, so nothing is ever down for the whole Mac; this keeps the app from waiting for the end of
/// a key press or a click.
public final class HeldInput: @unchecked Sendable {
    public static let shared = HeldInput()

    private let lock = NSLock()
    private let limit: Double
    private let watchdog = DispatchQueue(label: "held-input", qos: .userInteractive)
    private var held: [UUID: @Sendable () -> Void] = [:]

    init(limit: Double = 0.25) { self.limit = limit }

    /// Posts `press`, runs `body` and posts `release`, exactly once: at the end, on an error, or by
    /// the watchdog when `body` hangs.
    public func hold(
        press: () -> Void, release: @escaping @Sendable () -> Void, during body: () throws -> Void
    ) rethrows {
        let id = UUID()
        lock.withLock { held[id] = release }
        press()
        watchdog.asyncAfter(deadline: .now() + limit) { [weak self] in self?.release(id) }
        defer { self.release(id) }
        try body()
    }

    /// For the end of the app.
    public func releaseAll() {
        for id in lock.withLock({ Array(held.keys) }) { release(id) }
    }

    private func release(_ id: UUID) { lock.withLock { held.removeValue(forKey: id) }?() }
}
