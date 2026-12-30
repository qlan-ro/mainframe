import Foundation

/// An app the person always allows, in every chat.
public struct AlwaysAllowedApp: Codable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let bundleId: String
    public let identity: String
    /// For the person to read. `nil` when nobody macOS knows signed it.
    public let signer: String?
    public let mode: Mode
    /// Milliseconds since 1970.
    public let allowedAt: Int
    /// The person stopped an agent in it, so the next request asks in any case.
    var wasStopped = false
}

/// The person's "Always allow this app". Only an answer in the panel adds to it. It is read anew
/// every time, because another helper of this login may have changed it.
@MainActor struct AlwaysAllowed {
    let vault: any Vault

    var isAvailable: Bool { vault.read() != nil }

    var apps: [AlwaysAllowedApp] { Kept(from: vault).apps }

    /// Whether `app`, signed as it was then, may be used in `mode` without a question.
    func covers(_ app: MacApp, _ mode: Mode) -> Bool {
        apps.contains { entry in
            entry.isFor(app.bundleId) && entry.identity == app.identity && !entry.wasStopped
                && (entry.mode == .seeAndControl || entry.mode == mode)
        }
    }

    /// Takes the place of an earlier entry for the same bundle ID.
    func add(_ app: MacApp, _ mode: Mode) {
        guard let identity = app.identity else { return }
        let entry = AlwaysAllowedApp(
            id: "a_" + UUID().uuidString, name: app.name, bundleId: app.bundleId, identity: identity, signer: app.signer,
            mode: mode, allowedAt: Int(Date().timeIntervalSince1970 * 1000))
        save(apps.filter { !$0.isFor(app.bundleId) } + [entry])
    }

    func note(_ bundleId: String, wasStopped: Bool) {
        var apps = apps
        guard let index = apps.firstIndex(where: { $0.isFor(bundleId) && $0.wasStopped != wasStopped }) else { return }
        apps[index].wasStopped = wasStopped
        save(apps)
    }

    /// Returns what was removed. `nil` when the list couldn't be changed.
    func remove(_ id: String) -> [AlwaysAllowedApp]? {
        let removed = apps.filter { $0.id == id }
        return removed.isEmpty || save(apps.filter { $0.id != id }) ? removed : nil
    }

    @discardableResult private func save(_ apps: [AlwaysAllowedApp]) -> Bool {
        var kept = Kept(from: vault)
        kept.apps = apps
        return kept.save(to: vault)
    }
}

extension AlwaysAllowedApp {
    func isFor(_ bundleId: String) -> Bool { self.bundleId.lowercased() == bundleId.lowercased() }
}
