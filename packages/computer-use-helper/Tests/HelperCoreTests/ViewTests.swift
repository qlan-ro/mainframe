import Foundation
import HelperFakes
import Testing

@testable import HelperCore

/// What the agent gets to see after its actions.
@MainActor struct ViewTests {
    let rig = Rig()

    private func view(_ id: UInt64) async throws -> FreshView {
        guard case .acted(_, _, let view) = try await rig.reply(to: id) else { throw Rig.Unexpected() }
        return view
    }

    private func seen(_ id: UInt64) async throws -> Seen {
        guard case .seen(let seen) = try await view(id) else { throw Rig.Unexpected() }
        return seen
    }

    @Test func anActAnswersWithWhatChangedAndTheNextOneBuildsOnIt() async throws {
        let grant = try await rig.grant()
        let look = try await rig.look(grant)
        let first = try await seen(rig.act(grant, on: look, .setText(element: "e2", text: "Lamp"), .save))
        #expect(first.since == look && first.removed == [] && first.image == nil)
        #expect(first.elements.map(\.id) == ["e2", "e5"])
        #expect(first.elements.map(\.value) == ["Lamp", "Pressed"])
        #expect(first.elements.map(\.after) == [nil, "e4"])

        let second = try await seen(rig.act(grant, on: first.observationId, .save))
        #expect(second.since == first.observationId && second.elements.map(\.id) == ["e6"])
        #expect(try await rig.failure(rig.act(grant, on: first.observationId, .save)) == .windowChanged)
        #expect(rig.engine.looks.map(\.isAfterAct) == [false, true, true])
    }

    @Test func actingOnALaterPageDoesNotReportItsLastRowsGone() async throws {
        let rig = Rig(engine: FakeEngine(extraRows: 496))
        let grant = try await rig.grant()
        let id = rig.nextId()
        rig.session.handle(.observe(id: id, grant: grant, image: false, offset: 100))
        guard case .observed(_, let page) = try await rig.reply(to: id) else { throw Rig.Unexpected() }
        #expect(page.elements.first?.id == "e101" && page.elements.last?.id == "e400")
        var previous = page.observationId
        for _ in 0..<2 {
            let action = rig.act(grant, on: previous, .key("down", modifiers: []))
            guard case .acted(_, _, .seen(let next)) = try await rig.reply(to: action) else { throw Rig.Unexpected() }
            #expect(next.since == previous && next.truncated)
            #expect(next.elements.isEmpty)
            #expect(next.removed == [])
            previous = next.observationId
        }
    }

    @Test func anActionThatFailedIsFollowedByAViewToo() async throws {
        let grant = try await rig.grant()
        var look = try await rig.look(grant)
        for step in [FakeEngine.Step.refuse(.elementGone), .post(seen: false), .postAndFail(.savePanel)] {
            rig.engine.plan(step)
            look = try await seen(rig.act(grant, on: look, .save)).observationId
        }
        look = try await seen(rig.act(grant, on: look, .delete)).observationId
        #expect(rig.latestLook == look)
    }

    @Test func aViewThatFailsLeavesTheOutcomesAndNothingToActOn() async throws {
        let grant = try await rig.grant()
        let look = try await rig.look(grant)
        rig.engine.plan(.post(seen: true), .refuse(.noWindow))
        let id = rig.act(grant, on: look, .save)
        #expect(try await rig.outcomes(id) == [.init(.done)])
        #expect(try await view(id) == .missing(.noWindow))
        #expect(try await rig.failure(rig.act(grant, on: look, .save)) == .windowChanged)
    }

    @Test func nobodyLooksAfterAStop() async throws {
        let grant = try await rig.grant()
        let look = try await rig.look(grant)
        rig.engine.plan(.hang(posted: true))
        let id = rig.act(grant, on: look, .save)
        try await rig.until("the action") { rig.engine.posted.count == 1 }
        rig.session.handle(.cancel(chatId: "chat", requestId: id))
        #expect(try await view(id) == .none)
        try await rig.until("the engine's stop") { rig.engine.stoppedAt != nil }
        _ = try await rig.look(grant)
        #expect(rig.engine.looks.map(\.isAfterAct) == [false, false])
    }

    @Test func anImageComesOnlyWhenAskedForAndThenWithWholeFrames() async throws {
        let grant = try await rig.grant()
        let look = try await rig.look(grant)
        let id = rig.nextId()
        rig.session.handle(
            .act(ActRequest(id: id, grant: grant, observationId: look, actions: [.save], image: true)))
        let seen = try await seen(id)
        #expect(seen.image != nil && seen.since == nil && seen.elements.count == 5)
    }

    @Test func aListOfChangesIsUsedOnlyWhileItIsShorter() {
        func seen(_ id: String, _ values: [String: String], left: Int = 0) -> Seen {
            Seen(
                observationId: id, truncated: false, image: nil,
                elements: values.sorted { $0.key < $1.key }.map {
                    .init(id: $0.key, role: "staticText", label: "", value: $0.value, frame: [left, 0, 1, 1], enabled: true)
                })
        }
        let old = seen("o1", ["a": "1", "b": "2", "c": "3", "d": "4"])
        let less = seen("o2", ["a": "1", "b": "new", "d": "4"], left: 5).changes(since: old, hadImage: false)
        #expect(less.since == "o1" && less.elements.map(\.id) == ["b"] && less.removed == ["c"])
        let most = seen("o2", ["a": "x", "b": "y", "c": "z", "d": "4"]).changes(since: old, hadImage: false)
        #expect(most.since == nil && most.removed == nil && most.elements.count == 4)
        #expect(seen("o2", ["a": "1"]).changes(since: old, hadImage: false).since == nil)
    }
}
