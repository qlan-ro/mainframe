import Foundation

/// One daemon connection's question, grant and running requests. It decides; the daemon only asks.
@MainActor public final class Session {
    public struct Parts {
        public let engine: any Engine
        public let apps: any Apps
        public let panels: any Panels
        public let sign: any Sign
        public let permissions: any Permissions
        public let clock: any Clock
        public let vault: any Vault
        public var timing = Timing()

        public init(
            engine: any Engine, apps: any Apps, panels: any Panels, sign: any Sign,
            permissions: any Permissions, clock: any Clock, vault: any Vault, timing: Timing = Timing()
        ) {
            self.engine = engine
            self.apps = apps
            self.panels = panels
            self.sign = sign
            self.permissions = permissions
            self.clock = clock
            self.vault = vault
            self.timing = timing
        }
    }

    struct OpenQuestion {
        let request: AppRequest
        var app: MacApp?
        /// Set once the person said yes, while the app opens and macOS asks its own question.
        var allowed: Allowed?
        var isWaitingForMacOS = false
        var expiry: Timer?
    }

    struct Grant {
        let name: GrantName
        let requestId: UInt64
        let question: Question
        /// It stands on the list, so it ends when the app is taken off it.
        let isAlways: Bool
        var look: Look?
        var consent = Consent()
    }

    struct Running {
        let id: UInt64
        let chatId: String
        let work: Work
        let isAct: Bool
    }

    let parts: Parts
    var question: OpenQuestion?
    var grant: Grant?
    var running: [Running] = []
    /// While the person uses the approved app, and a little longer.
    var takeover: Timer?
    var cooledDownAt = -Double.infinity
    var isLocked = false
    var power = Switch.off
    /// Also where nothing can be kept, so the person confirms it once for each start of the helper.
    var confirmedSwitch: String?
    /// Called when the person has confirmed it, now or earlier.
    public var onSwitchedOn: () -> Void = {}
    /// The chat whose panel is open and unanswered.
    private var waitingChat: String?
    private var send: ((Outgoing) -> Void)?
    private var reported: [Permission]?
    private var lostAccess: Permission?
    private var observations = 0
    private let engineQueue = DispatchQueue(label: "engine", qos: .userInitiated)

    public init(_ parts: Parts) { self.parts = parts }

    /// A verified daemon is there, whose setting has been on since the time `switchId` names.
    /// Nothing carries over from the one before.
    public func connected(switchId: String, _ send: @escaping (Outgoing) -> Void) {
        endEverything(.disconnected)
        forgetSwitch()
        self.send = send
        reported = missing
        switchOn(switchId)
    }

    public func disconnected() {
        send = nil
        endEverything(.disconnected)
        forgetSwitch()
    }

    public func handle(_ message: Incoming) {
        switch message {
        case .hello, .unknown: break
        case .switchedOff: switchOff()
        case .ping(let chatId): endAll(except: chatId)
        case .status(let id):
            reported = missing
            reply(.status(id: id, missing: missing))
        case .requestApp(let request): ask(request)
        case .observe(let id, let grant, let image, let offset): observe(id, grant, wantsImage: image, offset: offset)
        case .act(let request): act(request)
        case .cancel(let chatId, let requestId): cancel(chatId, requestId)
        case .listAlwaysAllowed(let id): reply(.alwaysAllowed(id: id, alwaysAllowed.apps))
        case .revokeAlwaysAllowed(let id, let entryId): revoke(id, entryId)
        case .release(let name): if grant?.name == name { endGrant(.interrupted) }
        }
    }

    var alwaysAllowed: AlwaysAllowed { AlwaysAllowed(vault: parts.vault) }

    func reply(_ message: Outgoing) { send?(message) }

    // MARK: Panels

    /// Says that a panel for `chatId` now waits for the person.
    func waits(_ chatId: String) {
        guard waitingChat != chatId else { return }
        waitingChat = chatId
        reply(.waitingForPerson(chatId: chatId, true))
    }

    func waitIsOver() {
        guard let chatId = waitingChat else { return }
        waitingChat = nil
        reply(.waitingForPerson(chatId: chatId, false))
    }

    func takeDownPanel() {
        parts.panels.takeDown()
        waitIsOver()
    }

    // MARK: Permissions

    /// What macOS says is missing, and what turned out to be missing whatever it says.
    public var missing: [Permission] {
        let missing = parts.permissions.missing()
        guard let lostAccess, !missing.contains(lostAccess) else { return missing }
        return missing + [lostAccess]
    }

    public func checkPermissions() {
        guard send != nil, reported != missing else { return }
        reported = missing
        reply(.permissionsChanged(missing))
    }

    func access(_ permission: Permission, isLost: Bool) {
        if isLost {
            lostAccess = permission
        } else if lostAccess == permission {
            lostAccess = nil
        }
        checkPermissions()
    }

    // MARK: The engine's thread

    func nextObservationId() -> String {
        observations += 1
        return "o_\(observations)"
    }

    /// Runs `body` on the engine's thread and `then` back here, in order.
    func onEngine<Value: Sendable>(
        _ body: @escaping @Sendable () -> Value, then: @escaping @MainActor (Value) -> Void
    ) {
        engineQueue.async {
            let value = body()
            DispatchQueue.main.async { MainActor.assumeIsolated { then(value) } }
        }
    }
}
