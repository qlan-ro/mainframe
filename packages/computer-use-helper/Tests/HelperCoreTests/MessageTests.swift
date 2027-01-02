import Foundation
import Testing

@testable import HelperCore

struct MessageTests {
    private func decode(_ json: String) throws -> Incoming { try JSONDecoder().decode(Incoming.self, from: Data(json.utf8)) }

    @Test func theDocumentsRequestsAreRead() throws {
        let grant = GrantName(chatId: "chat_1", grantId: "g_81f0")
        let cases: [(String, Incoming)] = [
            (#"{ "type": "hello", "protocol": 1, "daemonVersion": "1.2.0", "switchId": "s_1" }"#, .hello(protocol: 1, switchId: "s_1")),
            (#"{ "type": "hello", "protocol": 2 }"#, .hello(protocol: 2, switchId: "")),
            (#"{ "type": "switchedOff" }"#, .switchedOff),
            (#"{ "type": "ping", "chatId": "chat_1" }"#, .ping(chatId: "chat_1")),
            (#"{ "type": "ping", "chatId": null }"#, .ping(chatId: nil)),
            (#"{ "type": "status", "id": 1 }"#, .status(id: 1)),
            (
                #"{ "type": "requestApp", "id": 2, "chatId": "chat_1", "chatTitle": "Fix", "provider": "Codex", "reportsTo": "Claude", "app": { "path": "/S.app" }, "mode": "seeOnly" }"#,
                .requestApp(
                    AppRequest(
                        id: 2, chatId: "chat_1", chatTitle: "Fix", provider: "Codex", reportsTo: "Claude", app: .path("/S.app"), mode: .seeOnly))
            ),
            (#"{ "type": "observe", "id": 3, "chatId": "chat_1", "grantId": "g_81f0" }"#, .observe(id: 3, grant: grant, image: false)),
            (
                #"{ "type": "observe", "id": 3, "chatId": "chat_1", "grantId": "g_81f0", "image": true, "offset": 300 }"#,
                .observe(id: 3, grant: grant, image: true, offset: 300)
            ),
            (#"{ "type": "cancel", "chatId": "chat_1", "requestId": 4 }"#, .cancel(chatId: "chat_1", requestId: 4)),
            (#"{ "type": "listAlwaysAllowed", "id": 5 }"#, .listAlwaysAllowed(id: 5)),
            (#"{ "type": "revokeAlwaysAllowed", "id": 6, "entryId": "a_1" }"#, .revokeAlwaysAllowed(id: 6, entryId: "a_1")),
            (#"{ "type": "release", "chatId": "chat_1", "grantId": "g_81f0" }"#, .release(grant)),
        ]
        for (json, message) in cases { #expect(try decode(json) == message) }
    }

    @Test func actionsAreReadAndUnknownOnesKeepTheirPlace() throws {
        let message = try decode(
            #"""
            { "type": "act", "id": 4, "chatId": "c", "grantId": "g", "observationId": "o_5", "later": 1, "actions": [
              { "kind": "setText", "element": "e2", "text": "Hello" }, { "kind": "press", "target": { "point": { "x": 40, "y": 60 } } },
              { "kind": "key", "key": "b", "modifiers": ["command"] }, { "kind": "scroll", "target": { "element": "e2" }, "dy": 240 },
              { "kind": "drag" }, { "kind": "press", "target": { "voice": 1 } }, { "kind": "key", "key": "b", "modifiers": ["hyper"] } ] }
            """#)
        guard case .act(let request) = message else { throw Unexpected() }
        #expect(
            request.actions == [
                .setText(element: "e2", text: "Hello"), .unknown, .key("b", modifiers: [.command]),
                .scroll(.element("e2"), dx: 0, dy: 240), .unknown, .unknown, .unknown,
            ])
    }

    @Test func newTypesAndValuesAreNoErrorAndMissingFieldsAre() throws {
        #expect(try decode(#"{ "type": "sing", "id": "x" }"#) == .unknown)
        guard case .requestApp(let request) = try decode(
            #"{ "type": "requestApp", "id": 2, "chatId": "c", "chatTitle": "", "app": { "url": "x" }, "mode": "hear" }"#)
        else { throw Unexpected() }
        #expect(request.app == .unknown && request.mode == .unknown)
        #expect(throws: (any Error).self) { try decode(#"{ "type": "observe", "id": 3 }"#) }
    }

    @Test func theListTellsNothingAboutTheIdentity() throws {
        let app = AlwaysAllowedApp(
            id: "a_1", name: "Shop", bundleId: "com.example.Shop", identity: "team:X", signer: nil, mode: .seeOnly, allowedAt: 5)
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let json = String(decoding: try encoder.encode(Outgoing.alwaysAllowed(id: 5, [app])), as: UTF8.self)
        #expect(
            json == #"{"apps":[{"allowedAt":5,"bundleId":"com.example.Shop","entryId":"a_1","mode":"seeOnly","name":"Shop"}],"id":5,"type":"alwaysAllowed"}"#)
    }

    @Test func aWaitingPanelNamesItsChat() throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let json = String(decoding: try encoder.encode(Outgoing.waitingForPerson(chatId: "c", true)), as: UTF8.self)
        #expect(json == #"{"chatId":"c","type":"waitingForPerson","waiting":true}"#)
    }

    @Test func theSwitchSaysWhereItStands() throws {
        let messages = try [SwitchState.waiting, .on, .refused].map { try JSONEncoder().encode(Outgoing.switched($0)) }
        let states = try messages.map { try JSONDecoder().decode([String: String].self, from: $0) }
        #expect(states == ["waiting", "on", "refused"].map { ["type": "switch", "state": $0] })
    }

    @Test func aFrameIsBigEndianAndABadOneNamesItsFaultOnly() throws {
        #expect(try Frame.encode(Outgoing.ping).prefix(4) == Data([0, 0, 0, 15]))
        func read(_ wire: Data) throws -> Incoming {
            var rest = wire
            return try Frame.decode(Incoming.self) { count in
                guard rest.count >= count else { throw FrameError.closed }
                defer { rest = rest.dropFirst(count) }
                return Data(rest.prefix(count))
            }
        }
        #expect(throws: FrameError.tooLarge(262_145)) { try read(Data([0, 4, 0, 1])) }
        #expect(throws: FrameError.malformed) { try read(Data([0, 0, 0, 6]) + Data("secret".utf8)) }
        #expect(throws: FrameError.closed) { try read(Data([0, 0, 0, 6, 1])) }
    }

    @Test func theDaemonBlocksTheSameApps() throws {
        let source = URL(filePath: #filePath).deletingLastPathComponent()
            .appending(path: "../../../core-rs/crates/mainframe-computer/src/blocked.rs")
        let list = try String(contentsOf: source, encoding: .utf8).split(separator: "&[&str] = &[")[1].split(separator: "];")[0]
        #expect(list.matches(of: /"([^"]+)"/).map { String($0.1) } == Blocked.starts)
    }

    struct Unexpected: Error {}
}
