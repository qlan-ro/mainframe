import Foundation
import HelperFakes
import Testing

@testable import HelperCore

/// Time that passes only when a test says so.
final class ManualClock: Clock {
    private var timers: [(at: Double, timer: HelperCore.Timer)] = []
    private(set) var now = 1_000.0

    func after(_ seconds: Double, _ run: @escaping @MainActor () -> Void) -> HelperCore.Timer {
        let timer = Timer(run)
        timers.append((now + seconds, timer))
        return timer
    }

    func pass(_ seconds: Double) {
        let end = now + seconds
        while let next = timers.filter({ $0.at <= end }).min(by: { $0.at < $1.at }) {
            timers.removeAll { $0.timer === next.timer }
            now = next.at
            next.timer.fire()
        }
        now = end
    }
}

/// A session with fakes around it, and everything it sent.
@MainActor final class Rig {
    let engine: FakeEngine
    let apps = FakeApps()
    let panels = FakePanels()
    let sign = FakeSign()
    let permissions = FakePermissions()
    let clock = ManualClock()
    let session: Session
    private(set) var sent: [Outgoing] = []
    private var lastId: UInt64 = 0

    /// Computer Use is on and was confirmed long ago, unless `isConfirmed` is false.
    init(vault: any Vault = FakeVault(), isConfirmed: Bool = true, engine: FakeEngine = FakeEngine()) {
        self.engine = engine
        session = Session(
            Session.Parts(
                engine: engine, apps: apps, panels: panels, sign: sign, permissions: permissions, clock: clock,
                vault: vault))
        if isConfirmed { session.confirmedSwitch = "s_1" }
        connect()
        if isConfirmed { sent = [] }
    }

    func connect(_ switchId: String = "s_1") { session.connected(switchId: switchId) { [weak self] in self?.sent.append($0) } }

    func nextId() -> UInt64 {
        lastId += 1
        return lastId
    }

    /// Waits for what another thread or task brings about.
    func until(_ what: Comment, _ isTrue: () -> Bool) async throws {
        for _ in 0..<1_000 where !isTrue() { try await Task.sleep(for: .milliseconds(10)) }
        try #require(isTrue(), what)
    }

    func reply(to id: UInt64) async throws -> Outgoing {
        var found: Outgoing?
        try await until("a reply to \(id), got \(sent)") {
            found = sent.first { $0.id == id }
            return found != nil
        }
        return try #require(found)
    }

    /// What the daemon heard about open panels, in order.
    var waits: [Bool] {
        sent.compactMap { if case .waitingForPerson("chat", let waits) = $0 { waits } else { nil } }
    }

    // MARK: Requests

    @discardableResult func ask(
        _ chat: String = "chat", app: AppTarget = .bundleId("com.example.Shop"), mode: Mode = .seeAndControl
    ) -> UInt64 {
        let id = nextId()
        session.handle(
            .requestApp(
                AppRequest(id: id, chatId: chat, chatTitle: "Fix it", provider: "Codex", reportsTo: "Claude", app: app, mode: mode)))
        return id
    }

    func untilPanel() async throws { try await until("a panel") { panels.shown != nil } }

    func answer(_ id: UInt64) async throws -> Answer {
        guard case .answer(_, let answer) = try await reply(to: id) else { throw Unexpected() }
        return answer
    }

    func grant(_ mode: Mode = .seeAndControl, chat: String = "chat") async throws -> GrantName {
        let id = ask(chat)
        try await untilPanel()
        panels.press(mode)
        guard case .approved(let grantId, _, _, _) = try await answer(id) else { throw Unexpected() }
        return GrantName(chatId: chat, grantId: grantId)
    }

    func look(_ grant: GrantName) async throws -> String {
        let id = nextId()
        session.handle(.observe(id: id, grant: grant, image: false))
        guard case .observed(_, let seen) = try await reply(to: id) else { throw Unexpected() }
        return seen.observationId
    }

    @discardableResult func act(_ grant: GrantName, on look: String, _ actions: Action...) -> UInt64 {
        act(grant, on: look, actions: actions)
    }

    @discardableResult func act(_ grant: GrantName, on look: String, actions: [Action]) -> UInt64 {
        let id = nextId()
        session.handle(.act(ActRequest(id: id, grant: grant, observationId: look, actions: actions)))
        return id
    }

    func outcomes(_ id: UInt64) async throws -> [Outcome] {
        guard case .acted(_, let outcomes, _) = try await reply(to: id) else { throw Unexpected() }
        return outcomes
    }

    func failure(_ id: UInt64) async throws -> Reason {
        guard case .failed(_, let reason) = try await reply(to: id) else { throw Unexpected() }
        return reason
    }

    var latestLook: String { session.grant?.look?.observation.observationId ?? "" }

    struct Unexpected: Error {}
}

extension Outgoing {
    var id: UInt64? {
        switch self {
        case .status(let id, _), .answer(let id, _), .observed(let id, _), .acted(let id, _, _), .failed(let id, _),
            .alwaysAllowed(let id, _):
            id
        default: nil
        }
    }
}

extension Action {
    static let save = Action.press(.element("e1"))
    static let delete = Action.press(.element("e4"))
}
