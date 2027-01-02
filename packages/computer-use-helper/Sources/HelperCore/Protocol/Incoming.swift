/// What the daemon sends.
public enum Incoming: Equatable, Sendable {
    /// `switchId` names the time Computer Use was switched on.
    case hello(protocol: Int, switchId: String)
    case switchedOff
    case ping(chatId: String?)
    case status(id: UInt64)
    case requestApp(AppRequest)
    /// With an image when `image` says so, or when the elements alone don't show enough.
    case observe(id: UInt64, grant: GrantName, image: Bool, offset: UInt = 0)
    case act(ActRequest)
    case cancel(chatId: String, requestId: UInt64)
    case release(GrantName)
    case listAlwaysAllowed(id: UInt64)
    case revokeAlwaysAllowed(id: UInt64, entryId: String)
    /// From a newer daemon.
    case unknown
}

public struct GrantName: Equatable, Sendable {
    public let chatId: String
    public let grantId: String

    public init(chatId: String, grantId: String) {
        self.chatId = chatId
        self.grantId = grantId
    }
}

public struct AppRequest: Equatable, Sendable {
    public let id: UInt64
    public let chatId: String
    public let chatTitle: String
    /// Who gets what the agent sees. `nil` from an older daemon.
    public let provider: String?
    /// Who else gets the account of what was done.
    public let reportsTo: String?
    public let app: AppTarget
    public let mode: Mode

    public init(
        id: UInt64, chatId: String, chatTitle: String, provider: String? = nil, reportsTo: String? = nil, app: AppTarget,
        mode: Mode
    ) {
        self.id = id
        self.chatId = chatId
        self.chatTitle = chatTitle
        self.provider = provider
        self.reportsTo = reportsTo
        self.app = app
        self.mode = mode
    }
}

public struct ActRequest: Equatable, Sendable {
    public let id: UInt64
    public let grant: GrantName
    public let observationId: String
    public let actions: [Action]
    /// Whether the view after the actions has to have an image.
    public let image: Bool

    public init(id: UInt64, grant: GrantName, observationId: String, actions: [Action], image: Bool = false) {
        self.id = id
        self.grant = grant
        self.observationId = observationId
        self.actions = actions
        self.image = image
    }
}

public enum AppTarget: Equatable, Sendable {
    case bundleId(String)
    case path(String)
    /// From a newer daemon.
    case unknown
}

public enum Mode: String, Codable, Sendable {
    case seeOnly, seeAndControl
    /// From a newer daemon.
    case unknown

    public init(from decoder: any Decoder) throws {
        self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
    }
}

extension Incoming: Decodable {
    private enum Key: String, CodingKey {
        case type, id, chatId, chatTitle, provider, reportsTo, app, mode, grantId, observationId, actions, requestId, entryId
        case image, offset, switchId
        case `protocol`
    }

    public init(from decoder: any Decoder) throws {
        let message = try decoder.container(keyedBy: Key.self)
        func grant() throws -> GrantName {
            GrantName(
                chatId: try message.decode(String.self, forKey: .chatId),
                grantId: try message.decode(String.self, forKey: .grantId)
            )
        }
        func image() throws -> Bool { try message.decodeIfPresent(Bool.self, forKey: .image) ?? false }
        func id() throws -> UInt64 { try message.decode(UInt64.self, forKey: .id) }

        switch try message.decode(String.self, forKey: .type) {
        case "hello":
            self = .hello(
                protocol: try message.decode(Int.self, forKey: .protocol),
                switchId: try message.decodeIfPresent(String.self, forKey: .switchId) ?? "")
        case "switchedOff":
            self = .switchedOff
        case "ping":
            self = .ping(chatId: try message.decodeIfPresent(String.self, forKey: .chatId))
        case "status":
            self = .status(id: try id())
        case "requestApp":
            self = .requestApp(
                AppRequest(
                    id: try id(),
                    chatId: try message.decode(String.self, forKey: .chatId),
                    chatTitle: try message.decode(String.self, forKey: .chatTitle),
                    provider: try message.decodeIfPresent(String.self, forKey: .provider),
                    reportsTo: try message.decodeIfPresent(String.self, forKey: .reportsTo),
                    app: try message.decode(AppTarget.self, forKey: .app),
                    mode: try message.decode(Mode.self, forKey: .mode)
                )
            )
        case "observe":
            let offset = try message.decodeIfPresent(UInt.self, forKey: .offset) ?? 0
            self = .observe(id: try id(), grant: try grant(), image: try image(), offset: offset)
        case "act":
            self = .act(
                ActRequest(
                    id: try id(),
                    grant: try grant(),
                    observationId: try message.decode(String.self, forKey: .observationId),
                    actions: try message.decode([Action].self, forKey: .actions),
                    image: try image()
                )
            )
        case "cancel":
            self = .cancel(
                chatId: try message.decode(String.self, forKey: .chatId),
                requestId: try message.decode(UInt64.self, forKey: .requestId)
            )
        case "release":
            self = .release(try grant())
        case "listAlwaysAllowed":
            self = .listAlwaysAllowed(id: try id())
        case "revokeAlwaysAllowed":
            self = .revokeAlwaysAllowed(id: try id(), entryId: try message.decode(String.self, forKey: .entryId))
        default:
            self = .unknown
        }
    }
}

extension AppTarget: Decodable {
    private enum Key: String, CodingKey { case bundleId, path }

    public init(from decoder: any Decoder) throws {
        let app = try decoder.container(keyedBy: Key.self)
        if let bundleId = try app.decodeIfPresent(String.self, forKey: .bundleId) {
            self = .bundleId(bundleId)
        } else if let path = try app.decodeIfPresent(String.self, forKey: .path) {
            self = .path(path)
        } else {
            self = .unknown
        }
    }
}
