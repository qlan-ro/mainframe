public enum Permission: String, Codable, Sendable, CaseIterable {
    case screenRecording, accessibility
}

public enum Answer: Equatable, Sendable {
    case approved(grantId: String, name: String, bundleId: String, mode: Mode)
    case denied, expired, notFound, notRunning, blocked, busy, coolingDown
    case permissionMissing([Permission])
}

public enum TargetChange: String, Sendable, Encodable {
    case quit, replaced
}

/// Whether the person confirmed that Computer Use is on.
public enum SwitchState: String, Sendable, Encodable {
    case waiting, on, refused
}

/// The window after the actions of a request.
public enum FreshView: Equatable, Sendable {
    case seen(Seen)
    case missing(Reason)
    /// The request was stopped, so nobody looked.
    case none
}

/// What the helper sends.
public enum Outgoing: Equatable, Sendable {
    case hello(helperVersion: String, missing: [Permission])
    case ping
    case switched(SwitchState)
    case status(id: UInt64, missing: [Permission])
    case answer(id: UInt64, Answer)
    case observed(id: UInt64, Seen)
    case acted(id: UInt64, [Outcome], FreshView)
    case failed(id: UInt64, Reason)
    case alwaysAllowed(id: UInt64, [AlwaysAllowedApp])
    /// The person allowed an app for good.
    case alwaysAllowedChanged
    /// Whether a panel for this chat is open and unanswered.
    case waitingForPerson(chatId: String, Bool)
    case stopped(GrantName)
    case targetChanged(GrantName, TargetChange)
    case screenLocked
    case personTookOver(GrantName)
    case permissionsChanged([Permission])
}

extension Outgoing: Encodable {
    private enum Key: String, CodingKey {
        case type, id, helperVersion, missingPermissions, answer, observation, outcomes, noView, reason
        case chatId, grantId, change, apps, waiting, state
        case `protocol`
    }

    public func encode(to encoder: any Encoder) throws {
        var message = encoder.container(keyedBy: Key.self)
        func type(_ name: String, id: UInt64? = nil) throws {
            try message.encode(name, forKey: .type)
            try message.encodeIfPresent(id, forKey: .id)
        }
        func grant(_ grant: GrantName) throws {
            try message.encode(grant.chatId, forKey: .chatId)
            try message.encode(grant.grantId, forKey: .grantId)
        }
        switch self {
        case .hello(let version, let missing):
            try type("hello")
            try message.encode(Limits.protocolVersion, forKey: .protocol)
            try message.encode(version, forKey: .helperVersion)
            try message.encode(missing, forKey: .missingPermissions)
        case .ping:
            try type("ping")
        case .switched(let state):
            try type("switch")
            try message.encode(state, forKey: .state)
        case .status(let id, let missing):
            try type("status", id: id)
            try message.encode(missing, forKey: .missingPermissions)
        case .answer(let id, let answer):
            try type("answer", id: id)
            try message.encode(answer, forKey: .answer)
        case .observed(let id, let observation):
            try type("observed", id: id)
            try message.encode(observation, forKey: .observation)
        case .acted(let id, let outcomes, let view):
            try type("acted", id: id)
            try message.encode(outcomes, forKey: .outcomes)
            switch view {
            case .seen(let observation): try message.encode(observation, forKey: .observation)
            case .missing(let reason): try message.encode(reason, forKey: .noView)
            case .none: break
            }
        case .failed(let id, let reason):
            try type("failed", id: id)
            try message.encode(reason, forKey: .reason)
        case .alwaysAllowed(let id, let apps):
            try type("alwaysAllowed", id: id)
            try message.encode(apps.map(ListedApp.init), forKey: .apps)
        case .alwaysAllowedChanged:
            try type("alwaysAllowedChanged")
        case .waitingForPerson(let chatId, let waiting):
            try type("waitingForPerson")
            try message.encode(chatId, forKey: .chatId)
            try message.encode(waiting, forKey: .waiting)
        case .stopped(let name):
            try type("stopped")
            try grant(name)
        case .targetChanged(let name, let change):
            try type("targetChanged")
            try grant(name)
            try message.encode(change, forKey: .change)
        case .screenLocked:
            try type("screenLocked")
        case .personTookOver(let name):
            try type("personTookOver")
            try grant(name)
        case .permissionsChanged(let missing):
            try type("permissionsChanged")
            try message.encode(missing, forKey: .missingPermissions)
        }
    }
}

/// An entry without the identity it is bound to, which is nobody else's business.
private struct ListedApp: Encodable {
    let entryId, name, bundleId: String
    let signer: String?
    let mode: Mode
    let allowedAt: Int

    init(_ app: AlwaysAllowedApp) {
        (entryId, name, bundleId) = (app.id, app.name, app.bundleId)
        (signer, mode, allowedAt) = (app.signer, app.mode, app.allowedAt)
    }
}

extension Answer: Encodable {
    private enum Key: String, CodingKey { case answer, grantId, app, mode, missingPermissions }
    private struct App: Encodable { let name, bundleId: String }

    public func encode(to encoder: any Encoder) throws {
        var answer = encoder.container(keyedBy: Key.self)
        try answer.encode(word, forKey: .answer)
        switch self {
        case .approved(let grantId, let name, let bundleId, let mode):
            try answer.encode(grantId, forKey: .grantId)
            try answer.encode(App(name: name, bundleId: bundleId), forKey: .app)
            try answer.encode(mode, forKey: .mode)
        case .permissionMissing(let missing):
            try answer.encode(missing, forKey: .missingPermissions)
        default:
            break
        }
    }

    private var word: String {
        switch self {
        case .approved: "approved"
        case .denied: "denied"
        case .expired: "expired"
        case .notFound: "notFound"
        case .notRunning: "notRunning"
        case .blocked: "blocked"
        case .busy: "busy"
        case .coolingDown: "coolingDown"
        case .permissionMissing: "permissionMissing"
        }
    }
}
