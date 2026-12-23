import Foundation

/// Everything that ends a question, a grant or a running request.
extension Session {
    func cancel(_ chatId: String, _ requestId: UInt64) {
        if let question, question.request.chatId == chatId, question.request.id == requestId {
            return endQuestion(.interrupted)
        }
        guard grant?.name.chatId == chatId else { return }
        // It asked for the app, and the person said yes in the meantime.
        if grant?.requestId == requestId { return endGrant(.interrupted) }
        closeConfirmation(of: requestId)
        stop(requestId, .interrupted)
    }

    /// The daemon's ping names the one chat whose process is alive.
    func endAll(except chatId: String?) {
        if question?.request.chatId != chatId { endQuestion(.interrupted) }
        if grant?.name.chatId != chatId { endGrant(.interrupted) }
    }

    /// Answers a running request at once with what is certain, without waiting for the engine.
    /// After this the engine posts nothing more for it.
    func stop(_ id: UInt64, _ reason: Reason) {
        guard let index = running.firstIndex(where: { $0.id == id }) else { return }
        let stopped = running.remove(at: index)
        guard let outcomes = stopped.work.end(reason) else { return }
        reply(stopped.isAct ? .acted(id: id, outcomes, .none) : .failed(id: id, reason))
    }

    private func stopAll(_ reason: Reason) {
        for request in running { stop(request.id, reason) }
    }

    func endGrant(_ reason: Reason) {
        guard grant != nil else { return }
        stopAll(reason)
        grant = nil
        takeover?.cancel()
        takeover = nil
        parts.apps.unwatch()
        parts.engine.leave()
        takeDownPanel()
        parts.sign.hide()
    }

    /// Before the helper quits.
    public func endEverythingForQuit() { endEverything(.disconnected) }

    func endEverything(_ reason: Reason) {
        endQuestion(reason)
        endGrant(reason)
    }

    func stopPressed(_ name: GrantName) {
        guard let grant, grant.name == name else { return }
        alwaysAllowed.note(grant.question.app.bundleId, wasStopped: true)
        endGrant(.interrupted)
        reply(.stopped(name))
    }

    /// Takes an app off the list, and away from a chat that has it because of the list.
    func revoke(_ id: UInt64, _ entryId: String) {
        guard let removed = alwaysAllowed.remove(entryId) else { return reply(.failed(id: id, .other)) }
        func isRemoved(_ app: MacApp?) -> Bool { removed.contains { entry in app.map { entry.isFor($0.bundleId) } ?? false } }
        if question?.allowed?.isAlways == true, isRemoved(question?.app) { endQuestion(.interrupted) }
        if let grant, grant.isAlways, isRemoved(grant.question.app) {
            endGrant(.interrupted)
            reply(.stopped(grant.name))
        }
        reply(.alwaysAllowed(id: id, alwaysAllowed.apps))
    }

    func appChanged(_ name: GrantName) {
        guard let grant, grant.name == name else { return }
        let change = parts.apps.change(of: grant.question.app) ?? .quit
        endGrant(.noWindow)
        reply(.targetChanged(name, change))
    }

    public func screenLocked() {
        isLocked = true
        endEverything(.interrupted)
        if case .waiting = power { takeDownPanel() }
        reply(.screenLocked)
    }

    public func screenUnlocked() {
        isLocked = false
        confirmSwitch()
    }

    // MARK: The person takes over

    /// The process the person's own input is watched for.
    public var approvedProcess: pid_t? { grant?.question.app.process?.pid }

    /// A real mouse or keyboard event reached the app `pid`. While a button is still down, the
    /// takeover doesn't run out.
    public func personActed(in pid: pid_t, isHolding: Bool) {
        guard pid == approvedProcess, let name = grant?.name else { return }
        let isNew = takeover == nil
        takeover?.cancel()
        let wait = isHolding ? .infinity : parts.timing.takeover
        takeover = wait.isFinite ? parts.clock.after(wait) { [weak self] in self?.takeover = nil } : Timer {}
        guard isNew else { return }
        stopAll(.personTookOver)
        grant?.look = nil
        reply(.personTookOver(name))
    }
}
