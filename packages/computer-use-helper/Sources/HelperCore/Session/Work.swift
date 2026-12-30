import Foundation

/// Why an engine did nothing. Thrown only while nothing of the current action was posted, or for
/// an action that ended halfway: `Work` knows which.
public enum EngineError: Error, Equatable {
    case refused(Reason)
    /// The person's yes to this one action is missing.
    case needsApproval(Subject)
    /// macOS doesn't let the helper reach the app, whatever its permission check says.
    case noAccess(Permission)
    /// `Work` was stopped or ran out of time.
    case stopped
}

/// One running request, shared by the main thread, which may stop it at any moment, and the
/// engine's thread, which asks it before every input it posts.
public final class Work: @unchecked Sendable {
    private let lock = NSLock()
    private let count: Int
    private let limit: Double
    private let lastDeadline: DispatchTime
    /// The person's yes to one press, until an action takes it.
    private var permit: Subject?
    /// What the current action took it for.
    private var approved: Subject?
    private var outcomes: [Outcome] = []
    private var posted = false
    private var deadline: DispatchTime = .distantFuture
    private var ended = false
    private var endReason: Reason?

    /// `count` actions, each with `limit` seconds and with `total` for all. A look has none.
    public init(count: Int = 0, limit: Double = 0, total: Double = .infinity, permit: Subject? = nil) {
        self.count = count
        self.limit = limit
        lastDeadline = total.isFinite ? .now() + total : .distantFuture
        self.permit = permit
    }

    /// Throws once the work is stopped or the current action is out of time.
    public func checkpoint() throws {
        try lock.withLock { try check() }
    }

    /// Has to come right before each input. After it, the action can't count as not done.
    public func willPost() throws {
        try lock.withLock {
            try check()
            posted = true
        }
    }

    /// Throws unless `subject` is harmless or the person allowed exactly this. A yes serves the first
    /// action that needs it and no other one.
    public func approve(_ subject: Subject, isRisky: Bool) throws {
        guard isRisky else { return }
        try lock.withLock {
            if approved != subject {
                guard permit == subject else { throw EngineError.needsApproval(subject) }
                permit = nil
                approved = subject
            }
        }
    }

    /// Sleeps in steps short enough to notice a stop.
    public func pause(_ seconds: Double) throws {
        let end = DispatchTime.now() + seconds
        repeat {
            try checkpoint()
            usleep(UInt32(min(0.01, max(0.001, seconds)) * 1e6))
        } while DispatchTime.now() < end
    }

    /// The person is in the app, so whatever would take it away from them has to stay undone.
    public var isPersonThere: Bool { lock.withLock { endReason == .personTookOver } }

    /// It was answered or stopped, so nothing may happen in the app any more.
    public var isOver: Bool { lock.withLock { ended } }

    private func check() throws {
        if ended || DispatchTime.now() > deadline { throw EngineError.stopped }
    }
}

extension Work {
    func beginAction() throws {
        try lock.withLock {
            guard !ended else { throw EngineError.stopped }
            posted = false
            approved = nil
            deadline = min(.now() + limit, lastDeadline)
        }
    }

    /// The actions are over, whatever became of them. Looking at what they did has a time of its own.
    func beginView(limit: Double) {
        lock.withLock {
            posted = false
            deadline = .now() + limit
        }
    }

    func finishAction(_ outcome: Outcome) {
        lock.withLock {
            if !ended { outcomes.append(outcome) }
            posted = false
        }
    }

    /// What `error` means for the current action.
    func outcome(of error: any Error) -> Outcome {
        let posted = lock.withLock { self.posted }
        let reason: Reason =
            switch error as? EngineError {
            case .refused(let reason): reason
            case .needsApproval: .needsApproval
            case .stopped: .timedOut
            case .noAccess, nil: .other
            }
        return Outcome(posted ? .unknown : .refused, reason)
    }

    /// Ends the work and says what is certain about each action. `nil` when it had ended already,
    /// so exactly one side answers the request.
    func end(_ reason: Reason?) -> [Outcome]? {
        lock.withLock {
            guard !ended else { return nil }
            ended = true
            endReason = reason
            let stoppedInside = outcomes.count < count && outcomes.allSatisfy { $0.status == .done }
            if let reason, stoppedInside {
                outcomes.append(Outcome(posted ? .unknown : .refused, reason))
            }
            while outcomes.count < count { outcomes.append(Outcome(.cancelled, reason)) }
            return outcomes
        }
    }
}
