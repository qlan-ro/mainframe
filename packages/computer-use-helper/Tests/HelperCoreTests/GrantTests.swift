import Foundation
import HelperFakes
import Testing

@testable import HelperCore

@MainActor struct GrantTests {
    let rig = Rig()

    enum End: CaseIterable { case release, otherChatAlive, nobodyAlive, disconnect, lock, stop, appQuit, sameChatAsks }

    @Test(arguments: End.allCases) func everyEndTakesTheGrantAndTheSign(_ end: End) async throws {
        let grant = try await rig.grant()
        let look = try await rig.look(grant)
        rig.engine.plan(.hang(posted: true))
        let running = rig.act(grant, on: look, .save)
        try await rig.until("the action") { rig.engine.posted.count == 1 }
        var event: Outgoing?
        switch end {
        case .release: rig.session.handle(.release(grant))
        case .otherChatAlive: rig.session.handle(.ping(chatId: "other"))
        case .nobodyAlive: rig.session.handle(.ping(chatId: nil))
        case .disconnect: rig.session.disconnected()
        case .lock:
            rig.session.screenLocked()
            event = .screenLocked
        case .stop:
            rig.sign.pressStop()
            event = .stopped(grant)
        case .appQuit:
            rig.apps.end(.quit)
            event = .targetChanged(grant, .quit)
        case .sameChatAsks: rig.ask()
        }
        #expect(!rig.sign.isShown && !rig.apps.isWatching)
        if let event { #expect(rig.sent.last == event) }
        if end == .disconnect {
            rig.connect()
        } else {
            #expect(try await rig.outcomes(running).map(\.status) == [.unknown])
        }
        try await rig.until("the engine's stop") { rig.engine.stoppedAt != nil }
        let late = rig.nextId()
        rig.session.handle(.observe(id: late, grant: grant, image: false))
        #expect(try await rig.failure(late) == .noGrant)
    }

    @Test func thePingOfItsOwnChatAndALateReleaseLeaveTheGrant() async throws {
        let grant = try await rig.grant()
        rig.session.handle(.ping(chatId: "chat"))
        rig.session.handle(.release(GrantName(chatId: "chat", grantId: "g_old")))
        #expect(rig.sign.isShown)
        _ = try await rig.look(grant)
    }

    @Test func anotherBinaryInItsPlaceEndsTheGrantBeforeTheNextLook() async throws {
        let grant = try await rig.grant()
        rig.apps.changed = .replaced
        let id = rig.nextId()
        rig.session.handle(.observe(id: id, grant: grant, image: false))
        #expect(try await rig.failure(id) == .noGrant)
        #expect(rig.sent.contains(.targetChanged(grant, .replaced)))
        #expect(!rig.sign.isShown)
    }

    @Test func aPersonInTheAppStopsTheBatchFirstAndIsReportedOnce() async throws {
        let grant = try await rig.grant()
        let look = try await rig.look(grant)
        rig.engine.plan(.post(seen: true), .hang(posted: false))
        let id = rig.act(grant, on: look, .save, .save, .save)
        try await rig.until("the first action") { rig.engine.posted.count == 1 }
        try await Task.sleep(for: .milliseconds(50))
        rig.session.personActed(in: 1, isHolding: false)
        #expect(rig.sent.last?.id != id)
        rig.session.personActed(in: 4_000, isHolding: false)
        rig.session.personActed(in: 4_000, isHolding: false)
        let acted = Outgoing.acted(
            id: id, [.init(.done), .init(.refused, .personTookOver), .init(.cancelled, .personTookOver)], .none)
        #expect(rig.sent.suffix(2) == [acted, .personTookOver(grant)])

        #expect(try await rig.failure(rig.act(grant, on: look, .save)) == .personTookOver)
        rig.clock.pass(1.5)
        rig.session.personActed(in: 4_000, isHolding: true)
        rig.clock.pass(60)
        #expect(try await rig.failure(rig.act(grant, on: look, .save)) == .personTookOver)
        rig.session.personActed(in: 4_000, isHolding: false)
        rig.clock.pass(2.1)
        // Over, but what was seen before no longer counts.
        #expect(try await rig.failure(rig.act(grant, on: look, .save)) == .windowChanged)
        let new = try await rig.look(grant)
        #expect(try await rig.outcomes(rig.act(grant, on: new, .save)) == [.init(.done)])
    }

    @Test func aLookOnItsWayIsWorthNothingAfterATakeover() async throws {
        let grant = try await rig.grant()
        rig.engine.plan(.hang(posted: false))
        let id = rig.nextId()
        rig.session.handle(.observe(id: id, grant: grant, image: false))
        rig.session.personActed(in: 4_000, isHolding: false)
        #expect(try await rig.failure(id) == .personTookOver)
    }

    @Test func aPermissionTakenAwayIsReportedAndClearedByALookThatWorks() async throws {
        let grant = try await rig.grant()
        rig.engine.plan(.loseAccess(.screenRecording))
        let id = rig.nextId()
        rig.session.handle(.observe(id: id, grant: grant, image: false))
        #expect(try await rig.failure(id) == .other)
        #expect(rig.sent.contains(.permissionsChanged([.screenRecording])))
        _ = try await rig.look(grant)
        #expect(rig.sent.contains(.permissionsChanged([])))
    }
}
