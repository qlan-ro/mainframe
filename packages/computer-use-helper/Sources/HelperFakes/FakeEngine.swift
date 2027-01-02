import Foundation
import HelperCore

/// An engine without a screen: one window with two buttons and two text fields. Typed text shows, and
/// each press adds a line.
public final class FakeEngine: Engine, @unchecked Sendable {
    public enum Step: Sendable {
        /// Posts, and says whether it saw an effect.
        case post(seen: Bool)
        case refuse(Reason)
        case postAndFail(Reason)
        case loseAccess(Permission)
        /// Runs until it is stopped, before or after posting.
        case hang(posted: Bool)
    }

    public static let labels = ["e1": "Save", "e2": "Title", "e3": "Password", "e4": "Delete account"]

    private let lock = NSLock()
    private var steps: [Step] = []
    private var reaches = true
    private var posts: [Action] = []
    private var stopped: [Date] = []
    private var requests: [LookRequest] = []

    private let extraRows: Int

    public init(extraRows: Int = 0) { self.extraRows = extraRows }

    /// What the next actions and looks do. After them, everything works.
    public func plan(_ steps: Step...) { lock.withLock { self.steps += steps } }
    public func setAccess(_ reaches: Bool) { lock.withLock { self.reaches = reaches } }
    public var posted: [Action] { lock.withLock { posts } }
    public var looks: [LookRequest] { lock.withLock { requests } }
    public var stoppedAt: Date? { lock.withLock { stopped.last } }

    public func hasAccess(to _: ProcessName) -> Bool { lock.withLock { reaches } }

    public func look(at _: ProcessName, _ request: LookRequest, work: Work) throws -> Look {
        lock.withLock { requests.append(request) }
        _ = try take(work, nil)
        let posted = posted
        let texts = posted.reduce(into: [String: String]()) { texts, action in
            if case .setText(let id, let text) = action { texts[id] = text }
        }
        let presses = posted.count { if case .press = $0 { true } else { false } }
        var elements = Self.labels.sorted { $0.key < $1.key }.enumerated().map { index, entry in
            Seen.Element(
                id: entry.key, role: ["e1", "e4"].contains(entry.key) ? "button" : "textField", label: entry.value,
                value: texts[entry.key], frame: [20, 20 + index * 40, 120, 28], enabled: true)
        }
        elements += (0..<(extraRows + presses)).map {
            Seen.Element(
                id: "e\(5 + $0)", role: "staticText", label: "", value: "Pressed", frame: [20, 200, 120, 20], enabled: true)
        }
        // A PNG of one pixel.
        let data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAfbLI3wAAAABJRU5ErkJggg=="
        let image = Seen.Image(mimeType: "image/png", width: 800, height: 600, data: data)
        let id = request.observationId
        let remaining = elements.dropFirst(Int(clamping: request.offset))
        let seen = Seen(
            observationId: id, truncated: remaining.count > Limits.elements, image: request.wantsImage ? image : nil,
            elements: Array(remaining.prefix(Limits.elements)))
        return Look(observation: seen, offset: request.offset, place: id)
    }

    public func perform(_ action: Action, in _: Look, work: Work) throws -> Bool {
        let element: String =
            switch action {
            case .press(.element(let id)): id
            case .setText("e3", _): throw EngineError.refused(.secureField)
            default: ""
            }
        let label = Self.labels[element] ?? ""
        try work.approve(Subject(label: label, window: "Fake", element: element), isRisky: Risk.isRisky(label))
        return try take(work, action)
    }

    public func leave() {}

    private func take(_ work: Work, _ action: Action?) throws -> Bool {
        let step = lock.withLock { steps.isEmpty ? .post(seen: true) : steps.removeFirst() }
        func post() throws {
            guard let action else { return }
            try work.willPost()
            lock.withLock { posts.append(action) }
        }
        switch step {
        case .post(let seen):
            try post()
            return seen
        case .refuse(let reason): throw EngineError.refused(reason)
        case .postAndFail(let reason):
            try post()
            throw EngineError.refused(reason)
        case .loseAccess(let permission): throw EngineError.noAccess(permission)
        case .hang(let posted):
            if posted { try post() }
            defer { lock.withLock { stopped.append(Date()) } }
            while true { try work.pause(0.01) }
        }
    }
}
