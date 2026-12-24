import Foundation
import HelperFakes
import Testing

@testable import HelperCore

@MainActor struct ActionTests {
    let rig = Rig()

    @Test func theFirstActionThatIsNotDoneStopsTheRest() async throws {
        let cases: [(FakeEngine.Step, Outcome)] = [
            (.refuse(.elementGone), .init(.refused, .elementGone)),
            (.postAndFail(.savePanel), .init(.unknown, .savePanel)),
            (.post(seen: false), .init(.unknown, .nothingChanged)),
        ]
        let grant = try await rig.grant()
        for (step, outcome) in cases {
            let look = try await rig.look(grant)
            rig.engine.plan(.post(seen: true), step)
            let outcomes = try await rig.outcomes(rig.act(grant, on: look, .save, .save, .save))
            #expect(outcomes == [.init(.done), outcome, .init(.cancelled)])
        }
        #expect(rig.engine.posted.count == 5)
    }

    @Test func whatTheProtocolForbidsIsNeverPosted() async throws {
        let grant = try await rig.grant()
        _ = try await rig.look(grant)
        let forbidden: [(Action, Reason)] = [
            (.key("c", modifiers: [.command]), .notAllowed),
            (.key("Q", modifiers: [.command, .control]), .notAllowed),
            (.key("S", modifiers: [.command]), .notAllowed),
            (.key("s", modifiers: [.command, .option]), .notAllowed),
            (.key("p", modifiers: [.command]), .notAllowed),
            (.key("tab", modifiers: [.command, .shift]), .notAllowed),
            (.key("ab", modifiers: []), .notAllowed),
            (.key("é", modifiers: []), .notAllowed),
            (.setText(element: "e2", text: String(repeating: "a", count: 2_001)), .notAllowed),
            (.setText(element: "e3", text: "hunter2"), .secureField),
            (.scroll(.element("e1"), dx: 0, dy: 2_001), .notAllowed),
            (.scroll(.element("e1"), dx: 0, dy: 0), .notAllowed),
            (.unknown, .notAllowed),
        ]
        for (action, reason) in forbidden {
            #expect(try await rig.outcomes(rig.act(grant, on: rig.latestLook, action)) == [.init(.refused, reason)], "\(action)")
        }
        #expect(rig.engine.posted.isEmpty)
        for key in ["b", "s"] {
            #expect(try await rig.outcomes(rig.act(grant, on: rig.latestLook, .key(key, modifiers: [.command]))) == [.init(.done)])
        }
    }

    @Test func aBatchNeedsTheLatestLookControlAndOneToTwentyActions() async throws {
        let grant = try await rig.grant()
        let old = try await rig.look(grant)
        let look = try await rig.look(grant)
        #expect(try await rig.failure(rig.act(grant, on: old, .save)) == .windowChanged)
        for count in [0, 21] {
            let actions = Array(repeating: Action.save, count: count)
            #expect(try await rig.failure(rig.act(grant, on: look, actions: actions)) == .notAllowed)
        }
        rig.session.handle(.release(grant))
        let seeing = try await rig.grant(.seeOnly)
        let seen = try await rig.look(seeing)
        #expect(try await rig.failure(rig.act(seeing, on: seen, .save)) == .notAllowed)
        #expect(rig.engine.posted.isEmpty)
    }

    @Test(arguments: [false, true]) func aCancelStopsTheEngineWithinAQuarterSecond(_ posted: Bool) async throws {
        let grant = try await rig.grant()
        let look = try await rig.look(grant)
        rig.engine.plan(.hang(posted: posted))
        let id = rig.act(grant, on: look, .save, .save)
        try await Task.sleep(for: .milliseconds(100))
        rig.session.handle(.cancel(chatId: "chat", requestId: id + 1))
        #expect(rig.sent.last?.id != id)
        let cancelledAt = Date()
        rig.session.handle(.cancel(chatId: "chat", requestId: id))
        // Answered right away, not when the engine notices.
        let first = Outcome(posted ? .unknown : .refused, .interrupted)
        #expect(rig.sent.last == .acted(id: id, [first, .init(.cancelled, .interrupted)], .none))
        try await rig.until("the engine's stop") { rig.engine.stoppedAt != nil }
        #expect(try #require(rig.engine.stoppedAt).timeIntervalSince(cancelledAt) < 0.25)
        // The grant stays.
        _ = try await rig.look(grant)
    }

    @Test func anEngineThatHangsIsReportedInTime() async throws {
        let grant = try await rig.grant()
        let look = try await rig.look(grant)
        rig.engine.plan(.hang(posted: true))
        let id = rig.act(grant, on: look, .save)
        try await rig.until("the action") { rig.engine.posted.count == 1 }
        rig.clock.pass(2.6)
        #expect(try await rig.outcomes(id) == [.init(.unknown, .timedOut)])
    }

    @Test func aRiskyActionNeedsItsOwnYesAndUsesItUp() async throws {
        let grant = try await rig.grant()
        var look = try await rig.look(grant)
        let refused = [Outcome(.done), Outcome(.refused, .needsApproval), Outcome(.cancelled)]
        #expect(try await rig.outcomes(rig.act(grant, on: look, .save, .delete, .save)) == refused)
        #expect(rig.panels.shown == .confirmation(Subject(label: "Delete account", window: "Fake", element: "e4")))
        #expect(rig.waits.last == true)
        // While the panel is open nothing else happens in the app.
        look = try await rig.look(grant)
        #expect(try await rig.failure(rig.act(grant, on: look, .save)) == .needsApproval)
        rig.panels.press(.seeAndControl)
        #expect(rig.panels.shown == nil && rig.waits.last == false)

        // One yes is one press, also inside a batch.
        let twice = [Outcome(.done), Outcome(.refused, .needsApproval)]
        #expect(try await rig.outcomes(rig.act(grant, on: look, .delete, .delete)) == twice)
        #expect(rig.engine.posted == [.save, .delete])
        rig.panels.press(.seeAndControl)
        look = try await rig.look(grant)
        #expect(try await rig.outcomes(rig.act(grant, on: look, .delete)) == [.init(.done)])
        look = try await rig.look(grant)
        #expect(try await rig.outcomes(rig.act(grant, on: look, .delete)) == [.init(.refused, .needsApproval)])
    }

    @Test func aYesIsForOneButtonAndNotForItsTwin() throws {
        func remove(_ element: String) -> Subject { Subject(label: "Remove", window: "People", element: element) }
        let work = Work(count: 3, limit: 10, permit: remove("e7"))
        try work.beginAction()
        #expect(throws: EngineError.needsApproval(remove("e8"))) { try work.approve(remove("e8"), isRisky: true) }
        try work.approve(remove("e7"), isRisky: true)
        try work.approve(remove("e7"), isRisky: true)
        try work.beginAction()
        #expect(throws: EngineError.needsApproval(remove("e7"))) { try work.approve(remove("e7"), isRisky: true) }
    }

    @Test func aRiskyActionThatWasRefusedIsNotAskedAgain() async throws {
        let grant = try await rig.grant()
        _ = try await rig.look(grant)
        _ = try await rig.outcomes(rig.act(grant, on: rig.latestLook, .delete))
        rig.panels.press(nil)
        rig.clock.pass(600)
        #expect(try await rig.outcomes(rig.act(grant, on: rig.latestLook, .delete)) == [.init(.refused, .notAllowed)])
        #expect(rig.panels.count == 2)
        #expect(rig.engine.posted.isEmpty)
    }

    @Test func anUnusedYesAndAnOpenConfirmationRunOut() async throws {
        let grant = try await rig.grant()
        _ = try await rig.look(grant)
        _ = try await rig.outcomes(rig.act(grant, on: rig.latestLook, .delete))
        rig.panels.press(.seeAndControl)
        rig.clock.pass(61)
        #expect(try await rig.outcomes(rig.act(grant, on: rig.latestLook, .delete)) == [.init(.refused, .needsApproval)])
        rig.clock.pass(301)
        #expect(rig.panels.shown == nil)
        _ = try await rig.outcomes(rig.act(grant, on: rig.latestLook, .delete))
        rig.session.handle(.release(grant))
        #expect(rig.panels.shown == nil)
    }

    @Test func onlyWordsThatStandAloneAreRisky() {
        for label in [
            "Send", "Delete account…", "Confirm order", "BUY NOW", "Löschen", "Șterge contul", "Clear all", "Sign document",
            "Merge pull request", "Move to Bin", "Approve",
        ] {
            #expect(Risk.isRisky(label), "\(label)")
        }
        for label in [
            "Save", "Sender", "Payload", "Bold", "Postal code", "Confirmed orders", "Sign in", "Sign-up", "Clear", "Running", "",
        ] { #expect(!Risk.isRisky(label), "\(label)") }
    }

    @Test func heldInputIsReleasedOnceEvenWhenItsThreadHangs() async throws {
        let count = Counter()
        let held = HeldInput(limit: 0.05)
        held.hold(press: {}, release: { count.add() }, during: { #expect(count.value == 0) })
        #expect(count.value == 1)
        held.hold(press: {}, release: { count.add() }, during: { usleep(300_000) })
        #expect(count.value == 2)
        held.hold(press: {}, release: { count.add() }, during: { held.releaseAll() })
        #expect(count.value == 3)
    }
}

final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    var value: Int { lock.withLock { count } }
    func add() { lock.withLock { count += 1 } }
}
