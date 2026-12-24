import Foundation

/// From a chat's question to its grant.
extension Session {
    func ask(_ request: AppRequest) {
        if let refusal = refusal(of: request) { return reply(refusal) }
        // The same chat asks again: its earlier question or grant is over.
        endQuestion(.interrupted)
        endGrant(.interrupted)
        let missing = parts.permissions.missing()
        guard missing.isEmpty else { return answer(request.id, .permissionMissing(missing)) }

        question = OpenQuestion(request: request)
        question?.expiry = parts.clock.after(parts.timing.question) { [weak self] in self?.expire(request.id) }
        Task {
            let found = await parts.apps.find(request.app)
            guard question?.request.id == request.id else { return }
            switch found {
            case .notFound: close(with: .notFound)
            case .app(let app) where Blocked.contains(app.bundleId): close(with: .blocked)
            case .blocked: close(with: .blocked)
            case .app(let app): decide(app, for: request)
            }
        }
    }

    private func refusal(of request: AppRequest) -> Outgoing? {
        let holder = question?.request.chatId ?? grant?.name.chatId
        if case .bundleId(let id) = request.app, Blocked.contains(id) { return .answer(id: request.id, .blocked) }
        guard power == .on else { return .failed(id: request.id, .notAllowed) }
        if let holder, holder != request.chatId { return .answer(id: request.id, .busy) }
        // Nobody can answer a panel behind the lock screen.
        if isLocked || request.app == .unknown || request.mode == .unknown {
            return .failed(id: request.id, .other)
        }
        return nil
    }

    private func answer(_ id: UInt64, _ answer: Answer) { reply(.answer(id: id, answer)) }

    private func decide(_ app: MacApp, for request: AppRequest) {
        question?.app = app
        guard app.process == nil || app.runsItsFile || app.isOtherVersion else { return close(with: .notRunning) }
        if alwaysAllowed.covers(app, request.mode) {
            return allow(Allowed(request.mode, isAlways: true), app, for: request)
        }
        if parts.clock.now < cooledDownAt { return close(with: .coolingDown) }
        show(app, for: request)
    }

    private func show(_ app: MacApp, for request: AppRequest) {
        let canBeAlways = app.identity != nil && alwaysAllowed.isAvailable
        let asked = Question(
            chatTitle: request.chatTitle, app: app, mode: request.mode, canBeAlways: canBeAlways,
            provider: request.provider, reportsTo: request.reportsTo)
        waits(request.chatId)
        parts.panels.ask(asked) { [weak self] answer in
            guard let self, question?.request.id == request.id, question?.allowed == nil else { return }
            waitIsOver()
            guard let answer else {
                coolDown()
                return close(with: .denied)
            }
            let mode = request.mode == .seeOnly ? .seeOnly : answer.mode
            let isAlways = answer.isAlways && canBeAlways
            alwaysAllowed.note(app.bundleId, wasStopped: false)
            if isAlways {
                alwaysAllowed.add(app, mode)
                reply(.alwaysAllowedChanged)
            }
            allow(Allowed(mode, isAlways: isAlways), app, for: request)
        }
    }

    private func allow(_ allowed: Allowed, _ app: MacApp, for request: AppRequest) {
        question?.allowed = allowed
        let granted = Question(chatTitle: request.chatTitle, app: app, mode: allowed.mode)
        Task { await self.start(granted, for: request) }
    }

    private func start(_ asked: Question, for request: AppRequest) async {
        func isOver() -> Bool { question?.request.id != request.id }
        var app = asked.app
        if app.process == nil || parts.apps.change(of: app) != nil {
            guard let opened = await parts.apps.open(app) else {
                return isOver() ? () : close(with: .notRunning)
            }
            guard isOver() || opened.isSameCode(as: asked.app) else { return close(with: .notRunning) }
            app = opened
        }
        guard !isOver() else { return }
        guard let process = app.process, !Blocked.contains(app.bundleId) else {
            return close(with: .notRunning)
        }
        let running = Question(chatTitle: asked.chatTitle, app: app, mode: asked.mode)
        question?.app = app
        reach(process, running, for: request)
    }

    /// Tries to read the app until macOS lets it, because its permission check also says yes while
    /// macOS is still asking the person.
    private func reach(_ process: ProcessName, _ asked: Question, for request: AppRequest) {
        let engine = parts.engine
        onEngine { engine.hasAccess(to: process) } then: { [weak self] hasAccess in
            guard let self else { return }
            guard question?.request.id == request.id else {
                if grant == nil { engine.leave() }
                return
            }
            if hasAccess {
                access(.accessibility, isLost: false)
                return give(asked, for: request)
            }
            waitForMacOS(asked, request.id)
            _ = parts.clock.after(parts.timing.accessRetry) { [weak self] in
                guard let self, question?.request.id == request.id else { return }
                reach(process, asked, for: request)
            }
        }
    }

    private func waitForMacOS(_ asked: Question, _ id: UInt64) {
        guard let chatId = question?.request.chatId, question?.isWaitingForMacOS == false else { return }
        question?.isWaitingForMacOS = true
        waits(chatId)
        parts.panels.waitForMacOS(asked) { [weak self] in
            guard let self, question?.request.id == id else { return }
            coolDown()
            close(with: .denied)
        }
    }

    private func give(_ asked: Question, for request: AppRequest) {
        guard parts.apps.change(of: asked.app) == nil else { return close(with: .notRunning) }
        let isAlways = question?.allowed?.isAlways ?? false
        endQuestion(nil)
        let grantId = "g_" + (0..<16).map { _ in String(UInt8.random(in: 0...255), radix: 16) }.joined()
        let name = GrantName(chatId: request.chatId, grantId: grantId)
        grant = Grant(name: name, requestId: request.id, question: asked, isAlways: isAlways)
        parts.sign.show(asked) { [weak self] in self?.stopPressed(name) }
        parts.apps.watch(asked.app) { [weak self] in self?.appChanged(name) }
        let approved = Answer.approved(
            grantId: grantId, name: asked.app.name, bundleId: asked.app.bundleId, mode: asked.mode)
        answer(request.id, approved)
    }

    private func expire(_ id: UInt64) {
        guard let question, question.request.id == id else { return }
        guard question.allowed != nil else { return close(with: .expired) }
        // The person said yes to us and macOS still doesn't let the helper in.
        close(with: .permissionMissing([.accessibility]))
        access(.accessibility, isLost: true)
    }

    private func close(with answer: Answer) {
        guard let id = question?.request.id else { return }
        endQuestion(nil)
        self.answer(id, answer)
    }

    /// After a no, no panel comes up for a while, whoever asks and for whatever.
    func coolDown() { cooledDownAt = parts.clock.now + parts.timing.cooldown }

    /// With a `reason` the request is answered; without one, the caller does that.
    func endQuestion(_ reason: Reason?) {
        guard let ended = question else { return }
        ended.expiry?.cancel()
        question = nil
        takeDownPanel()
        if let reason { reply(.failed(id: ended.request.id, reason)) }
    }
}

extension MacApp {
    /// Whether the process runs code from the app's file. Nothing can tell that for an unsigned app.
    var runsItsFile: Bool { codeHash.map(fileHashes.contains) ?? fileHashes.isEmpty }

    /// Whether this app, which the helper opened, is the one that was approved.
    func isSameCode(as approved: MacApp) -> Bool {
        bundleId == approved.bundleId && path == approved.path && fileHashes == approved.fileHashes && runsItsFile
    }
}
