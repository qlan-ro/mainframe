/// The person's answers about risky actions, for one grant.
struct Consent {
    private var refused: Set<Subject> = []
    private var allowed: (subject: Subject, until: Double)?
    /// The action the panel is open for, and the request that led to it.
    private(set) var open: (subject: Subject, requestId: UInt64)?

    /// A yes serves one press in one batch, and is gone afterwards even when nothing was pressed.
    mutating func takeAllowed(at now: Double) -> Subject? {
        defer { allowed = nil }
        return allowed.flatMap { now < $0.until ? $0.subject : nil }
    }

    /// A no counts for everything with the same words, also when the app made its button anew.
    func isRefused(_ subject: Subject) -> Bool { refused.contains(subject.words) }

    mutating func ask(_ subject: Subject, for requestId: UInt64) { open = (subject, requestId) }

    mutating func close() { open = nil }

    mutating func answer(_ yes: Bool, until: Double) {
        guard let subject = open?.subject else { return }
        open = nil
        if yes { allowed = (subject, until) } else { refused.insert(subject.words) }
    }
}
