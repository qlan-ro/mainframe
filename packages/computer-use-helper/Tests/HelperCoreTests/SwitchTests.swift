import HelperFakes
import Testing

@testable import HelperCore

extension Kept {
    @MainActor fileprivate static func confirm(_ id: String, in vault: any Vault) {
        var kept = Kept(from: vault)
        kept.switchId = id
        kept.save(to: vault)
    }
}

@MainActor struct SwitchTests {
    private let vault = FakeVault()

    private func states(_ rig: Rig) -> [SwitchState] {
        rig.sent.compactMap { if case .switched(let state) = $0 { state } else { nil } }
    }

    @Test func onlyAYesInThePanelSwitchesItOnAndItLastsUntilItIsSwitchedOff() async throws {
        let rig = Rig(vault: vault, isConfirmed: false)
        #expect(rig.panels.shown == .switchOn && states(rig) == [.waiting])
        // Nobody can ask for an app before that, and nothing the daemon says answers the panel.
        #expect(try await rig.failure(rig.ask()) == .notAllowed)
        rig.connect()
        #expect(rig.panels.shown == .switchOn)
        rig.panels.press(.seeAndControl)
        #expect(rig.panels.shown == nil && states(rig).last == .on)
        _ = try await rig.grant()

        // A helper that starts again remembers it for this time, and for no other one.
        let restarted = Rig(vault: vault, isConfirmed: false)
        #expect(restarted.panels.shown == nil && states(restarted) == [.on])
        restarted.connect("s_2")
        #expect(restarted.panels.shown == .switchOn)
        restarted.connect("s_1")
        restarted.session.handle(.switchedOff)
        restarted.connect("s_1")
        #expect(restarted.panels.shown == .switchOn && states(restarted).last == .waiting)
    }

    @Test func aNoLeavesItOff() async throws {
        let rig = Rig(vault: vault, isConfirmed: false)
        rig.panels.press(nil)
        #expect(states(rig) == [.waiting, .refused] && rig.panels.shown == nil)
        #expect(try await rig.failure(rig.ask()) == .notAllowed)
        #expect(Rig(vault: vault, isConfirmed: false).panels.shown == .switchOn)
    }

    @Test func switchingItOffEndsTheGrantAndKeepsTheList() async throws {
        let rig = Rig(vault: vault, isConfirmed: false)
        rig.panels.press(.seeAndControl)
        rig.ask()
        try await rig.untilPanel()
        rig.panels.press(.seeAndControl, always: true)
        try await rig.until("a grant") { rig.sign.isShown }
        rig.session.handle(.switchedOff)
        #expect(!rig.sign.isShown && rig.session.alwaysAllowed.apps.count == 1)
        #expect(try await rig.failure(rig.ask()) == .notAllowed)
    }

    @Test func withoutAPlaceToKeepItEachStartOfTheHelperAsks() {
        vault.data = nil
        let rig = Rig(vault: vault, isConfirmed: false)
        rig.panels.press(.seeAndControl)
        rig.connect()
        #expect(rig.panels.shown == nil && states(rig).last == .on)
        #expect(Rig(vault: vault, isConfirmed: false).panels.shown == .switchOn)
    }

    @Test func behindALockedScreenThePanelWaits() {
        let rig = Rig(vault: vault, isConfirmed: false)
        rig.session.screenLocked()
        #expect(rig.panels.shown == nil)
        rig.session.screenUnlocked()
        #expect(rig.panels.shown == .switchOn)
        rig.session.disconnected()
        #expect(rig.panels.shown == nil)

        // The keychain can't be read while the screen is locked.
        rig.session.screenLocked()
        rig.connect()
        Kept.confirm("s_1", in: vault)
        rig.session.screenUnlocked()
        #expect(rig.panels.shown == nil && states(rig).last == .on)
    }
}
