import Foundation

/// Where the person's lasting answers are kept: a place no other process can write to, or none.
@MainActor public protocol Vault: AnyObject {
    /// `nil` when this build has no such place. Then nothing can be allowed for good.
    func read() -> Data?
    func write(_ data: Data) -> Bool
}

/// What the person decided in the helper's own panels and what outlives the helper.
struct Kept: Codable {
    var apps: [AlwaysAllowedApp] = []
    /// The daemon's name for the time Computer Use was switched on that the person confirmed.
    var switchId: String?

    @MainActor init(from vault: any Vault) {
        guard let data = vault.read(), let kept = try? JSONDecoder().decode(Kept.self, from: data) else { return }
        self = kept
    }

    @MainActor @discardableResult func save(to vault: any Vault) -> Bool {
        (try? JSONEncoder().encode(self)).map(vault.write) ?? false
    }
}
