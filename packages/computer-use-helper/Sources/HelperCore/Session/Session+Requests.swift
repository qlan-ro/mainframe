import Foundation

/// Looking at the approved app and acting in it.
extension Session {
    func observe(_ id: UInt64, _ name: GrantName) {
        guard let process = usable(name, for: id) else { return }
        let work = Work()
        let observationId = nextObservationId()
        let engine = parts.engine
        running.append(Running(id: id, chatId: name.chatId, work: work, isAct: false))
        onEngine {
            Result { try engine.look(at: process, observationId: observationId, work: work) }
        } then: { [weak self] result in
            guard let self, work.end(nil) != nil else { return }
            running.removeAll { $0.id == id }
            switch result {
            case .success(let look):
                grant?.look = look
                access(.screenRecording, isLost: false)
                reply(.observed(id: id, look.observation))
            case .failure(let error):
                noteAccess(error)
                reply(.failed(id: id, work.outcome(of: error).reason ?? .other))
            }
        }
    }

    func act(_ request: ActRequest) {
        guard usable(request.grant, for: request.id) != nil else { return }
        if let refusal = refusal(of: request) { return reply(.failed(id: request.id, refusal)) }
        guard let look = grant?.look else { return }
        let permitted = grant?.consent.takeAllowed(at: parts.clock.now)
        let work = Work(count: request.actions.count, limit: parts.timing.action) { $0 == permitted }
        let engine = parts.engine
        running.append(Running(id: request.id, chatId: request.grant.chatId, work: work, isAct: true))
        // A hung app can hold up the engine's thread past every checkpoint.
        let limit = parts.timing.action * Double(request.actions.count) + 0.5
        let guardTimer = parts.clock.after(limit) { [weak self] in self?.stop(request.id, .timedOut) }
        onEngine { work.run(request.actions, in: look, with: engine) } then: { [weak self] error in
            guardTimer.cancel()
            guard let self, let outcomes = work.end(nil) else { return }
            running.removeAll { $0.id == request.id }
            finish(request.id, outcomes, error)
        }
    }

    /// The process to work with, when `name` is the grant and nothing speaks against using it now.
    private func usable(_ name: GrantName, for id: UInt64) -> ProcessName? {
        func refuse(_ reason: Reason) -> ProcessName? {
            reply(.failed(id: id, reason))
            return nil
        }
        guard let grant, grant.name == name, let process = grant.question.app.process else {
            return refuse(.noGrant)
        }
        if parts.apps.change(of: grant.question.app) != nil {
            appChanged(name)
            return refuse(.noGrant)
        }
        return takeover == nil ? process : refuse(.personTookOver)
    }

    private func refusal(of request: ActRequest) -> Reason? {
        guard let grant else { return .noGrant }
        if grant.question.mode != .seeAndControl { return .notAllowed }
        if !(1...Limits.actions).contains(request.actions.count) { return .notAllowed }
        if grant.consent.open != nil { return .needsApproval }
        return grant.look?.observation.observationId == request.observationId ? nil : .windowChanged
    }

    private func finish(_ id: UInt64, _ outcomes: [Outcome], _ error: EngineError?) {
        if let error { noteAccess(error) }
        guard case .needsApproval(let subject) = error, let consent = grant?.consent else {
            return reply(.acted(id: id, outcomes))
        }
        let isCoolingDown = parts.clock.now < cooledDownAt
        if consent.isRefused(subject) || isCoolingDown {
            return reply(.acted(id: id, outcomes.map { $0.reason == .needsApproval ? .init(.refused, .notAllowed) : $0 }))
        }
        reply(.acted(id: id, outcomes))
        confirm(subject, for: id)
    }

    private func confirm(_ subject: Subject, for id: UInt64) {
        guard let grant else { return }
        let name = grant.name
        self.grant?.consent.ask(subject, for: id)
        let expiry = parts.clock.after(parts.timing.question) { [weak self] in
            guard let self, self.grant?.name == name else { return }
            closeConfirmation(of: id)
        }
        waits(name.chatId)
        parts.panels.confirm(subject, grant.question) { [weak self] yes in
            expiry.cancel()
            guard let self, self.grant?.name == name, self.grant?.consent.open?.requestId == id else { return }
            if !yes { coolDown() }
            self.grant?.consent.answer(yes, until: parts.clock.now + parts.timing.permit)
            takeDownPanel()
        }
    }

    func closeConfirmation(of requestId: UInt64) {
        guard grant?.consent.open?.requestId == requestId else { return }
        grant?.consent.close()
        takeDownPanel()
    }

    private func noteAccess(_ error: any Error) {
        if case .noAccess(let permission) = error as? EngineError { access(permission, isLost: true) }
    }
}

extension Work {
    /// Runs the actions in order until one doesn't end as done. Returns why it stopped early.
    func run(_ actions: [Action], in look: Look, with engine: any Engine) -> EngineError? {
        for action in actions {
            do {
                try beginAction()
                try action.check()
                let hadEffect = try engine.perform(action, in: look, work: self)
                finishAction(hadEffect ? Outcome(.done) : Outcome(.unknown, .nothingChanged))
                if !hadEffect { return nil }
            } catch {
                finishAction(outcome(of: error))
                return error as? EngineError
            }
        }
        return nil
    }
}

extension Action {
    /// The protocol's limits, whatever the daemon let through.
    func check() throws {
        let isAllowed =
            switch self {
            case .press: true
            case .setText(_, let text): text.unicodeScalars.count <= Limits.textCharacters
            case .key(let key, let modifiers): Shortcuts.isKey(key) && !Shortcuts.isRefused(key, modifiers)
            case .scroll(_, let dx, let dy):
                (dx, dy) != (0, 0) && max(dx.magnitude, dy.magnitude) <= Limits.scroll
            case .unknown: false
            }
        if !isAllowed { throw EngineError.refused(.notAllowed) }
    }
}
