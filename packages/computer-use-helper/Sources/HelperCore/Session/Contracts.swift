import Foundation

/// The part that reads one app's window and posts input to it. Its calls come one at a time, on a
/// thread of their own, and may block. It checks `Work` before each input it posts.
public protocol Engine: Sendable {
    /// Whether macOS really lets the helper reach the app: reads something from it.
    func hasAccess(to app: ProcessName) -> Bool
    func look(at app: ProcessName, _ request: LookRequest, work: Work) throws -> Look
    /// Whether the action had a visible effect. Throws when it was not done.
    func perform(_ action: Action, in look: Look, work: Work) throws -> Bool
    /// The grant is over, so nothing about the app is kept. Comes at any time and doesn't block.
    func leave()
}

public struct LookRequest: Equatable, Sendable {
    public let observationId: String
    /// Without it the engine sends an image only when the elements don't show enough.
    public let wantsImage: Bool
    public let offset: UInt
    /// The app is still busy with an action, so the engine waits until it is done.
    public let isAfterAct: Bool

    public init(observationId: String, wantsImage: Bool, offset: UInt = 0, isAfterAct: Bool = false) {
        self.observationId = observationId
        self.wantsImage = wantsImage
        self.offset = offset
        self.isAfterAct = isAfterAct
    }
}

public struct Look: Sendable {
    /// With every element, and without the image once it was sent.
    public internal(set) var observation: Seen
    let offset: UInt
    var hadImage = false
    /// Whatever the engine needs to find the same window and elements again.
    public let place: any Sendable

    public init(observation: Seen, offset: UInt, place: any Sendable) {
        self.observation = observation
        self.offset = offset
        self.place = place
    }

    func withoutImage() -> Look {
        var look = self
        look.hadImage = observation.image != nil
        look.observation.image = nil
        return look
    }
}

/// A process, and not another one that got its number later.
public struct ProcessName: Equatable, Sendable {
    public let pid: pid_t
    public let startedAt: UInt64

    public init(pid: pid_t, startedAt: UInt64) {
        self.pid = pid
        self.startedAt = startedAt
    }
}

/// An app as the panel names it and as the grant is bound to it.
public struct MacApp: Equatable, Sendable {
    public let name: String
    public let bundleId: String
    public let path: String
    /// `nil` when nobody macOS knows signed it.
    public let signer: String?
    /// Of the code that runs. `nil` while none does, and when it isn't signed or no longer matches its file.
    public let codeHash: Data?
    /// Of the code in the app's file, one for each signed slice, so another build is another app.
    public let fileHashes: Set<Data>
    /// Who signed it, in a form that stays the same in the next version of the app. The file's own
    /// hashes when no team did, and `nil` for an app without a signature.
    public let identity: String?
    /// The code that runs isn't in the file, but `identity` signed both for the same IDs, as after an update.
    public let isOtherVersion: Bool
    public let isBrowser: Bool
    public let process: ProcessName?

    public init(
        name: String, bundleId: String, path: String, signer: String?, codeHash: Data?,
        fileHashes: Set<Data> = [], identity: String? = nil, isOtherVersion: Bool = false, isBrowser: Bool = false,
        process: ProcessName?
    ) {
        self.name = name
        self.bundleId = bundleId
        self.path = path
        self.signer = signer
        self.codeHash = codeHash
        self.fileHashes = fileHashes
        self.identity = identity
        self.isOtherVersion = isOtherVersion
        self.isBrowser = isBrowser
        self.process = process
    }
}

public enum Found: Equatable, Sendable {
    case app(MacApp)
    case blocked
    case notFound
}

@MainActor public protocol Apps: AnyObject {
    func find(_ target: AppTarget) async -> Found
    /// Opens the app and waits until it runs. `nil` when it doesn't within 10 seconds.
    func open(_ app: MacApp) async -> MacApp?
    /// `nil` while the same signed process still runs.
    func change(of app: MacApp) -> TargetChange?
    /// Calls back once, when the process ends or runs other code. Until `unwatch`.
    func watch(_ app: MacApp, changed: @escaping @MainActor () -> Void)
    func unwatch()
}

public struct Question: Equatable, Sendable {
    public let chatTitle: String
    public let app: MacApp
    public let mode: Mode
    /// Whether the panel offers "Always allow this app".
    public let canBeAlways: Bool
    /// Who gets what the agent sees.
    public let provider: String?
    /// Who else gets the account of what was done.
    public let reportsTo: String?

    public init(
        chatTitle: String, app: MacApp, mode: Mode, canBeAlways: Bool = false, provider: String? = nil,
        reportsTo: String? = nil
    ) {
        self.chatTitle = chatTitle
        self.app = app
        self.mode = mode
        self.canBeAlways = canBeAlways
        self.provider = provider
        self.reportsTo = reportsTo
    }
}

/// What the person allowed.
public struct Allowed: Equatable, Sendable {
    public let mode: Mode
    public let isAlways: Bool

    public init(_ mode: Mode, isAlways: Bool = false) {
        self.mode = mode
        self.isAlways = isAlways
    }
}

/// Shows one panel at a time, and calls `answered` at most once, only for input that came from the
/// person's own mouse or keyboard.
@MainActor public protocol Panels: AnyObject {
    /// `nil` means no.
    func ask(_ question: Question, answered: @escaping @MainActor (Allowed?) -> Void)
    func confirm(_ subject: Subject, _ question: Question, answered: @escaping @MainActor (Bool) -> Void)
    /// Says that macOS now asks about the app too, and lets the person give up.
    func waitForMacOS(_ question: Question, gaveUp: @escaping @MainActor () -> Void)
    /// Asks whether agents may ask for apps at all.
    func switchOn(answered: @escaping @MainActor (Bool) -> Void)
    func takeDown()
}

/// Always visible while a chat holds an app.
@MainActor public protocol Sign: AnyObject {
    func show(_ question: Question, stop: @escaping @MainActor () -> Void)
    func hide()
}

@MainActor public protocol Permissions: AnyObject {
    func missing() -> [Permission]
}

/// Time, so tests don't have to wait for it.
@MainActor public protocol Clock: AnyObject {
    var now: Double { get }
    func after(_ seconds: Double, _ run: @escaping @MainActor () -> Void) -> Timer
}

@MainActor public final class Timer {
    private var run: (@MainActor () -> Void)?

    public init(_ run: @escaping @MainActor () -> Void) { self.run = run }

    public func cancel() { run = nil }

    public func fire() {
        let run = run
        self.run = nil
        run?()
    }
}

public final class SystemClock: Clock {
    public init() {}

    public var now: Double { ProcessInfo.processInfo.systemUptime }

    public func after(_ seconds: Double, _ run: @escaping @MainActor () -> Void) -> Timer {
        let timer = Timer(run)
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
            MainActor.assumeIsolated { timer.fire() }
        }
        return timer
    }
}
