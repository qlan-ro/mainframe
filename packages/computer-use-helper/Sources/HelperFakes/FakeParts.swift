import Foundation
import HelperCore

public final class FakeApps: Apps {
    public var found: Found = .app(FakeApps.shop)
    public var opened: MacApp? = FakeApps.shop
    public var changed: TargetChange?
    private var onChange: (@MainActor () -> Void)?
    public var isWatching: Bool { onChange != nil }

    public static let shop = MacApp(
        name: "Shop", bundleId: "com.example.Shop", path: "/Applications/Shop.app", signer: "Example Ltd (ABCDE12345)",
        codeHash: Data([1]), fileHashes: [Data([1])], identity: "team:ABCDE12345",
        process: ProcessName(pid: 4_000, startedAt: 1))

    public init() {}

    public func find(_: AppTarget) async -> Found { found }
    public func open(_: MacApp) async -> MacApp? { opened }
    public func change(of _: MacApp) -> TargetChange? { changed }
    public func watch(_: MacApp, changed: @escaping @MainActor () -> Void) { onChange = changed }
    public func unwatch() { onChange = nil }

    public func end(_ change: TargetChange) {
        changed = change
        onChange?()
        changed = nil
    }
}

public final class FakePanels: Panels {
    public enum Shown: Equatable { case question(Question), confirmation(Subject), waiting, switchOn }

    public private(set) var shown: Shown?
    public private(set) var count = 0
    /// Called for every panel, to answer it by itself.
    public var onShow: ((Shown) -> Void)?
    private var answer: ((Allowed?) -> Void)?

    public init() {}

    public func ask(_ question: Question, answered: @escaping @MainActor (Allowed?) -> Void) {
        show(.question(question), answered)
    }

    public func confirm(_ subject: Subject, _: Question, answered: @escaping @MainActor (Bool) -> Void) {
        show(.confirmation(subject)) { answered($0 != nil) }
    }

    public func waitForMacOS(_: Question, gaveUp: @escaping @MainActor () -> Void) { show(.waiting) { _ in gaveUp() } }

    public func switchOn(answered: @escaping @MainActor (Bool) -> Void) { show(.switchOn) { answered($0 != nil) } }

    public func takeDown() {
        shown = nil
        answer = nil
    }

    /// The person's click.
    public func press(_ mode: Mode?, always: Bool = false) { answer?(mode.map { Allowed($0, isAlways: always) }) }

    private func show(_ panel: Shown, _ answer: @escaping (Allowed?) -> Void) {
        shown = panel
        count += 1
        self.answer = answer
        onShow?(panel)
    }
}

public final class FakeSign: Sign {
    private var stop: (@MainActor () -> Void)?
    public var isShown: Bool { stop != nil }

    public init() {}

    public func show(_: Question, stop: @escaping @MainActor () -> Void) { self.stop = stop }
    public func hide() { stop = nil }
    public func pressStop() { stop?() }
}

public final class FakePermissions: Permissions {
    public var isMissing: [Permission] = []

    public init() {}

    public func missing() -> [Permission] { isMissing }
}

public final class FakeVault: Vault {
    public var data: Data? = Data()

    public init() {}

    public func read() -> Data? { data }

    public func write(_ data: Data) -> Bool {
        guard self.data != nil else { return false }
        self.data = data
        return true
    }
}
