public enum Action: Equatable, Sendable {
    case press(Target)
    case setText(element: String, text: String)
    case key(String, modifiers: Set<Modifier>)
    case scroll(Target, dx: Int, dy: Int)
    /// Of a kind, a key or a modifier this version doesn't know.
    case unknown
}

public enum Target: Equatable, Sendable {
    case element(String)
    case point(x: Int, y: Int)
}

public enum Modifier: String, Sendable {
    case command, shift, option, control
}

extension Action: Decodable {
    private enum Key: String, CodingKey { case kind, target, element, text, key, modifiers, dx, dy }

    public init(from decoder: any Decoder) throws {
        let action = try decoder.container(keyedBy: Key.self)
        switch try action.decode(String.self, forKey: .kind) {
        case "press":
            self = try action.decode(KnownTarget.self, forKey: .target).target.map(Self.press) ?? .unknown
        case "setText":
            self = .setText(
                element: try action.decode(String.self, forKey: .element),
                text: try action.decode(String.self, forKey: .text)
            )
        case "key":
            let names = try action.decodeIfPresent([String].self, forKey: .modifiers) ?? []
            let modifiers = names.compactMap(Modifier.init)
            let key = try action.decode(String.self, forKey: .key)
            self = modifiers.count == names.count ? .key(key, modifiers: Set(modifiers)) : .unknown
        case "scroll":
            let dx = try action.decodeIfPresent(Int.self, forKey: .dx) ?? 0
            let dy = try action.decodeIfPresent(Int.self, forKey: .dy) ?? 0
            let target = try action.decode(KnownTarget.self, forKey: .target).target
            self = target.map { .scroll($0, dx: dx, dy: dy) } ?? .unknown
        default:
            self = .unknown
        }
    }
}

private struct KnownTarget: Decodable {
    let target: Target?

    private enum Key: String, CodingKey { case element, point }
    private struct Point: Decodable { let x, y: Int }

    init(from decoder: any Decoder) throws {
        let keys = try decoder.container(keyedBy: Key.self)
        if let element = try keys.decodeIfPresent(String.self, forKey: .element) {
            target = .element(element)
        } else if let point = try keys.decodeIfPresent(Point.self, forKey: .point) {
            target = .point(x: point.x, y: point.y)
        } else {
            target = nil
        }
    }
}

public struct Outcome: Equatable, Sendable, Encodable {
    public enum Status: String, Encodable, Sendable { case done, refused, cancelled, unknown }

    public let status: Status
    public let reason: Reason?

    public init(_ status: Status, _ reason: Reason? = nil) {
        self.status = status
        self.reason = reason
    }
}

/// Codes instead of sentences, so no text from the screen can travel as one.
public enum Reason: String, Encodable, Sendable {
    case elementGone, windowChanged, outsideWindow, secureField, notAllowed, needsApproval, savePanel, noGrant
    case noWindow, personTookOver, interrupted, timedOut, disconnected, other
}
