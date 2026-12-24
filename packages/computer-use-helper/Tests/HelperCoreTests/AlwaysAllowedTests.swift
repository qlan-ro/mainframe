import Foundation
import HelperFakes
import Testing

@testable import HelperCore

@MainActor struct AlwaysAllowedTests {
    let vault = FakeVault()
    let rig: Rig

    init() { rig = Rig(vault: vault) }

    private func shop(
        _ bundleId: String = "com.example.Shop", identity: String? = "team:ABCDE12345", codeHash: Data = Data([1])
    ) -> MacApp {
        MacApp(
            name: "Shop", bundleId: bundleId, path: "/Applications/Shop.app", signer: "Example Ltd", codeHash: codeHash,
            fileHashes: [codeHash], identity: identity, process: FakeApps.shop.process)
    }

    /// Allows the app for good and gives it back.
    private func allow(_ mode: Mode = .seeAndControl) async throws {
        let id = rig.ask(mode: mode)
        try await rig.untilPanel()
        rig.panels.press(mode, always: true)
        try await release(id)
    }

    private func release(_ id: UInt64, _ rig: Rig? = nil, chat: String = "chat") async throws {
        let rig = rig ?? self.rig
        guard case .approved(let grantId, _, _, _) = try await rig.answer(id) else { throw Rig.Unexpected() }
        rig.session.handle(.release(GrantName(chatId: chat, grantId: grantId)))
    }

    private func list(_ rig: Rig) async throws -> [AlwaysAllowedApp] {
        let id = rig.nextId()
        rig.session.handle(.listAlwaysAllowed(id: id))
        guard case .alwaysAllowed(_, let apps) = try await rig.reply(to: id) else { throw Rig.Unexpected() }
        return apps
    }

    @Test func itHoldsForEveryChatAndANewVersionAfterTheHelperStartsAgain() async throws {
        try await allow()
        #expect(rig.sent.contains(.alwaysAllowedChanged))
        let restarted = Rig(vault: vault)
        restarted.apps.found = .app(shop(codeHash: Data([2])))
        restarted.apps.opened = shop(codeHash: Data([2]))
        try await release(restarted.ask("other"), restarted, chat: "other")
        #expect(restarted.panels.count == 0)
        #expect(try await list(restarted).map(\.bundleId) == ["com.example.Shop"])
    }

    @Test func anotherSignerOrMoreThanWasAllowedAsksAgain() async throws {
        try await allow(.seeOnly)
        try await release(rig.ask(mode: .seeOnly))
        #expect(rig.panels.count == 1)
        rig.ask(mode: .seeAndControl)
        try await rig.untilPanel()
        rig.panels.takeDown()

        rig.apps.found = .app(shop(identity: "team:ZZZZZ99999"))
        let id = rig.ask(mode: .seeOnly)
        try await rig.untilPanel()
        rig.panels.press(.seeOnly, always: true)
        try await release(id)
        // One entry for a bundle ID, for who signs it now.
        #expect(try await list(rig).map(\.identity) == ["team:ZZZZZ99999"])
    }

    @Test func nothingTheDaemonSendsAddsAnEntryOrSkipsThePanel() async throws {
        let app = #""app": { "bundleId": "com.example.Shop" }, "mode": "seeAndControl""#
        let entry = #"{ "id": "a_1", "bundleId": "com.example.Shop", "identity": "team:ABCDE12345", "mode": "seeAndControl" }"#
        let messages = [
            #"{ "type": "addAlwaysAllowed", "id": 90, \#(app) }"#,
            #"{ "type": "alwaysAllowed", "id": 91, "apps": [\#(entry)] }"#,
            #"{ "type": "listAlwaysAllowed", "id": 92, "apps": [\#(entry)] }"#,
            #"{ "type": "revokeAlwaysAllowed", "id": 93, "entryId": "a_1", "apps": [\#(entry)] }"#,
            #"{ "type": "requestApp", "id": 94, "chatId": "chat", "chatTitle": "", \#(app), "always": true, "isAlways": true, "answer": "approved" }"#,
        ]
        for message in messages { rig.session.handle(try JSONDecoder().decode(Incoming.self, from: Data(message.utf8))) }
        try await rig.untilPanel()
        #expect(try await list(rig).isEmpty && vault.data == Data())
        rig.panels.press(.seeAndControl)
        try await release(94)
        #expect(try await list(rig).isEmpty)
    }

    @Test func takingAnAppOffTheListEndsTheGrantItGave() async throws {
        try await allow()
        let id = rig.ask()
        guard case .approved(let grantId, _, _, _) = try await rig.answer(id) else { throw Rig.Unexpected() }
        let grant = GrantName(chatId: "chat", grantId: grantId)
        let entry = try #require(try await list(rig).first)
        rig.session.handle(.revokeAlwaysAllowed(id: 80, entryId: "a_other"))
        #expect(rig.sent.last == .alwaysAllowed(id: 80, [entry]) && rig.sign.isShown)
        rig.session.handle(.revokeAlwaysAllowed(id: 81, entryId: entry.id))
        #expect(rig.sent.suffix(2) == [.stopped(grant), .alwaysAllowed(id: 81, [])])
        #expect(!rig.sign.isShown)
        rig.ask()
        try await rig.untilPanel()
    }

    @Test func aBlockedAppStaysBlockedWhateverTheListSays() async throws {
        let terminal = shop("com.apple.Terminal", identity: "apple")
        AlwaysAllowed(vault: vault).add(terminal, .seeAndControl)
        #expect(try await rig.answer(rig.ask(app: .bundleId("com.apple.Terminal"))) == .blocked)
        rig.apps.found = .app(terminal)
        #expect(try await rig.answer(rig.ask(app: .path("/x.app"))) == .blocked)
        rig.apps.found = .blocked
        #expect(try await rig.answer(rig.ask()) == .blocked)
        #expect(rig.panels.count == 0)
    }

    @Test func afterAStopTheNextRequestIsAskedInAnyCase() async throws {
        try await allow()
        rig.ask()
        try await rig.until("a grant") { rig.sign.isShown }
        rig.sign.pressStop()
        // Also by a helper that started since.
        let restarted = Rig(vault: vault)
        let id = restarted.ask()
        try await restarted.untilPanel()
        restarted.panels.press(.seeAndControl)
        try await release(id, restarted)
        try await release(restarted.ask(), restarted)
        #expect(restarted.panels.count == 1)
    }

    @Test func itIsOfferedOnlyWhereItCanBeKept() async throws {
        func isOffered(_ rig: Rig) async throws -> Bool {
            rig.ask()
            try await rig.untilPanel()
            guard case .question(let question) = rig.panels.shown else { throw Rig.Unexpected() }
            return question.canBeAlways
        }
        #expect(try await isOffered(rig))
        rig.apps.found = .app(shop(identity: nil))
        #expect(try await !isOffered(rig))
        vault.data = nil
        #expect(try await !isOffered(Rig(vault: vault)))
    }
}
