/// The numbers of `docs/guides/computer-use-protocol.md`, version 1.
public enum Limits {
    public static let protocolVersion = 1
    public static let requestFrame = 256 * 1024
    public static let replyFrame = 4 * 1024 * 1024
    public static let actions = 20
    public static let textCharacters = 2_000
    public static let elements = 300
    public static let elementTextCharacters = 200
    public static let imageEdge = 1_280
    public static let imageBase64Bytes = 2 * 1024 * 1024
    public static let scroll = 2_000
}

public struct Timing: Sendable {
    public var heartbeat = 2.0
    public var silence = 6.0
    public var handshake = 5.0
    public var question = 300.0
    public var cooldown = 30.0
    public var takeover = 2.0
    public var action = 5.0
    /// For all actions of one request together.
    public var batch = 30.0
    /// For the view after them.
    public var view = 3.0
    /// How long the person's yes to one risky action waits for it.
    public var permit = 60.0
    /// Between two tries to reach the app while macOS asks the person about it.
    public var accessRetry = 0.5

    public init() {}
}
