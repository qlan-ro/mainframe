import Foundation
import HelperFakes
import Testing

@testable import HelperCore

@MainActor struct QuestionTests {
    let rig = Rig()

    @Test func aYesGivesAGrantForThisChatAndShowsTheSign() async throws {
        let id = rig.ask()
        try await rig.untilPanel()
        let asked = Question(
            chatTitle: "Fix it", app: FakeApps.shop, mode: .seeAndControl, canBeAlways: true, provider: "Codex",
            reportsTo: "Claude")
        #expect(rig.panels.shown == .question(asked))
        #expect(!rig.sign.isShown)
        rig.panels.press(.seeAndControl)
        guard case .approved(let grantId, "Shop", "com.example.Shop", .seeAndControl) = try await rig.answer(id) else {
            throw Rig.Unexpected()
        }
        #expect(grantId.wholeMatch(of: /[A-Za-z0-9_-]{1,64}/) != nil)
        #expect(rig.sign.isShown && rig.apps.isWatching && rig.panels.shown == nil)
    }

    @Test func thePersonCanAllowLessButNeverMoreThanAsked() async throws {
        let less = rig.ask(mode: .seeAndControl)
        try await rig.untilPanel()
        rig.panels.press(.seeOnly)
        guard case .approved(_, _, _, .seeOnly) = try await rig.answer(less) else { throw Rig.Unexpected() }
        let more = rig.ask(mode: .seeOnly)
        try await rig.untilPanel()
        rig.panels.press(.seeAndControl)
        guard case .approved(_, _, _, .seeOnly) = try await rig.answer(more) else { throw Rig.Unexpected() }
    }

    @Test func afterANoNobodyIsAskedForHalfAMinute() async throws {
        let id = rig.ask()
        try await rig.untilPanel()
        rig.panels.press(nil)
        #expect(try await rig.answer(id) == .denied)
        #expect(try await rig.answer(rig.ask("other", app: .bundleId("com.example.Notes"))) == .coolingDown)
        rig.clock.pass(29)
        #expect(try await rig.answer(rig.ask()) == .coolingDown)
        #expect(rig.panels.count == 1)
        rig.clock.pass(2)
        rig.ask()
        try await rig.untilPanel()
    }

    @Test(arguments: ["com.apple.Terminal", "ro.qlan.mainframe", "COM.APPLE.SECURITYAGENT", "com.microsoft.VSCodeInsiders", "com.apple.Automator", "com.raycast.macos"])
    func aBlockedAppIsNeverAsked(_ bundleId: String) async throws {
        #expect(try await rig.answer(rig.ask(app: .bundleId(bundleId))) == .blocked)
        #expect(rig.panels.count == 0)
    }

    @Test func anAppNamedByPathIsBlockedByWhatItIs() async throws {
        rig.apps.found = .app(
            MacApp(name: "Notes", bundleId: "com.apple.Terminal", path: "/x.app", signer: nil, codeHash: nil, process: nil))
        #expect(try await rig.answer(rig.ask(app: .path("/x.app"))) == .blocked)
        rig.apps.found = .blocked
        #expect(try await rig.answer(rig.ask(app: .path("/x.app"))) == .blocked)
        rig.apps.found = .notFound
        #expect(try await rig.answer(rig.ask(app: .path("/x.app"))) == .notFound)
        #expect(rig.panels.count == 0)
    }

    @Test func onlyOneChatAtATime() async throws {
        rig.ask("one")
        try await rig.untilPanel()
        #expect(try await rig.answer(rig.ask("two")) == .busy)
        rig.panels.press(.seeOnly)
        try await rig.until("a grant") { rig.sign.isShown }
        #expect(try await rig.answer(rig.ask("two")) == .busy)
    }

    @Test func aQuestionRunsOutAndMissingPermissionsComeFirst() async throws {
        let id = rig.ask()
        try await rig.untilPanel()
        rig.clock.pass(301)
        #expect(try await rig.answer(id) == .expired)
        #expect(rig.panels.shown == nil)
        rig.permissions.isMissing = [.screenRecording]
        #expect(try await rig.answer(rig.ask()) == .permissionMissing([.screenRecording]))
        #expect(rig.panels.count == 1)
    }

    @Test func anAppThatDoesNotStartOrIsAnotherOneGetsNoGrant() async throws {
        let slices: Set = [Data([1]), Data([3])]
        rig.apps.found = .app(shop(runs: nil, slices, isOpen: false))
        let refused = [
            nil, shop(runs: Data([2]), [Data([2])]), shop(runs: Data([1]), [Data([1])]), shop(runs: Data([9]), slices),
            shop(runs: nil, slices), shop(runs: Data([9]), slices, isOtherVersion: true),
        ]
        for opened in refused {
            rig.apps.opened = opened
            let id = rig.ask()
            try await rig.untilPanel()
            rig.panels.press(.seeOnly)
            #expect(try await rig.answer(id) == .notRunning)
        }
        #expect(!rig.sign.isShown)
        rig.apps.opened = shop(runs: Data([3]), slices)
        _ = try await rig.grant()
    }

    @Test func aRunningAppThatIsNotTheOneInItsFileIsNotAskedFor() async throws {
        for hash in [nil, Data([9])] {
            rig.apps.found = .app(shop(runs: hash, [Data([1])]))
            #expect(try await rig.answer(rig.ask()) == .notRunning)
        }
        #expect(rig.panels.count == 0)
    }

    @Test func anotherVersionThatAlreadyRunsIsAllowed() async throws {
        rig.apps.found = .app(shop(runs: Data([9]), [Data([1])], isOtherVersion: true))
        rig.apps.opened = nil
        let id = rig.ask()
        try await rig.untilPanel()
        rig.panels.press(.seeOnly)
        guard case .approved = try await rig.answer(id) else { throw Rig.Unexpected() }
    }

    @Test func anAppWithoutASignatureCanStillBeAllowed() async throws {
        rig.apps.found = .app(shop(runs: nil, [], isOpen: false))
        rig.apps.opened = shop(runs: Data([1]), [])
        let id = rig.ask()
        try await rig.untilPanel()
        rig.panels.press(.seeOnly)
        #expect(try await rig.answer(id) == .notRunning)
        rig.apps.opened = shop(runs: nil, [])
        _ = try await rig.grant()
    }

    private func shop(runs hash: Data?, _ slices: Set<Data>, isOpen: Bool = true, isOtherVersion: Bool = false) -> MacApp {
        let shop = FakeApps.shop
        return MacApp(
            name: shop.name, bundleId: shop.bundleId, path: shop.path, signer: shop.signer, codeHash: hash,
            fileHashes: slices, isOtherVersion: isOtherVersion, process: isOpen ? shop.process : nil)
    }

    @Test func aYesFromMacOSIsTriedAndNotBelieved() async throws {
        rig.engine.setAccess(false)
        let id = rig.ask()
        try await rig.untilPanel()
        rig.panels.press(.seeAndControl)
        try await rig.until("the wait for macOS") { rig.panels.shown == .waiting }
        #expect(!rig.sign.isShown)
        rig.clock.pass(301)
        #expect(try await rig.answer(id) == .permissionMissing([.accessibility]))
        #expect(rig.sent.contains(.permissionsChanged([.accessibility])))

        rig.engine.setAccess(true)
        _ = try await rig.grant()
        #expect(rig.sent.contains(.permissionsChanged([])))
    }

    @Test func theDaemonHearsHowLongEachPanelWaits() async throws {
        rig.engine.setAccess(false)
        let id = rig.ask()
        #expect(rig.waits.isEmpty)
        try await rig.untilPanel()
        #expect(rig.waits == [true])
        rig.panels.press(.seeAndControl)
        #expect(rig.waits == [true, false])
        try await rig.until("the wait for macOS") { rig.panels.shown == .waiting }
        #expect(rig.waits == [true, false, true])
        rig.session.handle(.cancel(chatId: "chat", requestId: id))
        #expect(rig.waits == [true, false, true, false])
    }

    @Test func aCancelledQuestionTakesItsPanelAndALateYesWithIt() async throws {
        let open = rig.ask()
        try await rig.untilPanel()
        rig.session.handle(.cancel(chatId: "other", requestId: open))
        #expect(rig.panels.shown != nil)
        rig.session.handle(.cancel(chatId: "chat", requestId: open))
        #expect(rig.panels.shown == nil)

        let approved = rig.ask()
        try await rig.untilPanel()
        rig.panels.press(.seeOnly)
        try await rig.until("a grant") { rig.sign.isShown }
        rig.session.handle(.cancel(chatId: "chat", requestId: approved))
        #expect(!rig.sign.isShown)
    }

    @Test func aLockedScreenEndsTheQuestionAndAsksNothingNew() async throws {
        let id = rig.ask()
        try await rig.untilPanel()
        rig.session.screenLocked()
        #expect(rig.panels.shown == nil && rig.sent.last == .screenLocked)
        #expect(try await rig.failure(id) == .interrupted)
        #expect(try await rig.failure(rig.ask()) == .other)
        rig.session.screenUnlocked()
        rig.ask()
        try await rig.untilPanel()
    }
}
