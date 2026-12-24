import ApplicationServices
import Foundation
import HelperCore

/// What the engine keeps about the app it works in, from one request to the next.
final class AppMemory {
    let process: ProcessName
    let signals: Signals
    /// Asked once for its page. Asking again would start its wait again.
    let isElectron: Bool
    var names = Names()
    let focus = Focus()
    private var camera: Camera?
    /// The last picture taken while nobody acted.
    private var idle: Snapshot?
    private(set) var actedAt = DispatchTime.now()
    private var pressedAt = DispatchTime.now()
    /// When the last action ended or the last look did.
    private var restsSince = DispatchTime.now()
    private(set) var isUsed = false
    /// The window of the last look, with its sheets and menus.
    var content = Content()
    var windows: [CGWindowID] = []
    /// Something was pressed, so the window should soon be different from this one.
    var awaited: (content: Content, isKey: Bool)?
    /// Windows that stayed empty although somebody waited for their content.
    var empty: Set<Element> = []
    var hasPage = false
    /// WebKit puts a value into whichever field has the focus.
    var isWebKit = false
    private var isFullDescriptionOurs = false
    private var commands: [String: MenuCommand] = [:]

    init(_ process: ProcessName) {
        self.process = process
        isElectron = WebPage.request(from: Element.app(process.pid))
        signals = Signals(of: Element.app(process.pid), pid: process.pid)
    }

    deinit {
        signals.stop()
        if isFullDescriptionOurs { WebPage.setFullDescription(of: Element.app(process.pid), isOn: false) }
    }

    /// Whether the app was asked for it now or before.
    func requestFullDescription() -> Bool {
        guard !isFullDescriptionOurs else { return true }
        isFullDescriptionOurs = WebPage.setFullDescription(of: Element.app(process.pid), isOn: true)
        return isFullDescriptionOurs
    }

    /// The menu item with this shortcut. Searching the menus is slow, so that happens once for each.
    func command(_ key: String, _ modifiers: Set<Modifier>, in app: Element) -> MenuCommand? {
        let name = (modifiers.map(\.rawValue).sorted() + [key]).joined(separator: "-")
        if let known = commands[name], known.has(key, modifiers) { return known }
        commands[name] = MenuCommand.find(key, modifiers, in: app)
        return commands[name]
    }

    /// Asking macOS for its list of windows is slow, so that happens only when they changed.
    func camera(for place: Place) throws -> Camera {
        if let camera, camera.shows(place) { return camera }
        let new = try Camera(place)
        camera = new
        return new
    }

    // MARK: Pace

    /// Comes right before every input. One that presses something may make the app move the focus a
    /// little later.
    func willPost(_ work: Work, isPress: Bool = false) throws {
        try work.willPost()
        actedAt = .now()
        if isPress { pressedAt = actedAt }
    }

    /// What was heard since the look nobody caused, so it proves nothing later on.
    func beginAction() {
        if !isUsed { signals.ignoreChanges(since: restsSince) }
        isUsed = true
    }

    func rest(at place: Place, isLook: Bool) {
        restsSince = .now()
        if isLook { isUsed = false }
        watchIdly(place)
    }

    /// How long the focus has to stay on an element before it counts.
    var focusHold: Double { isWebKit || DispatchTime.now() < pressedAt + 0.5 ? 0.2 : 0.04 }

    /// Waits until the app has been silent for a moment, at the longest until `end`.
    func quiet(for moment: Double, until end: DispatchTime, _ work: Work) throws {
        while true {
            let now = DispatchTime.now()
            let since = max(signals.last, actedAt, restsSince)
            if now >= since + moment || now >= end { return }
            try work.pause(0.005)
        }
    }

    // MARK: What moves by itself

    /// Takes a picture on another thread, for the next action to be compared with.
    private func watchIdly(_ place: Place) {
        idle = (try? camera(for: place)).map { Snapshot($0, scale: Evidence.scale(place)) }
    }

    /// The picture from the end of the look or action before.
    func idlePicture(of place: Place) -> (picture: Grey, at: DispatchTime)? {
        guard let idle, let camera, camera.shows(place), idle.camera === camera else { return nil }
        return idle.wait()
    }
}

/// A picture that is taken in the background.
final class Snapshot: @unchecked Sendable {
    private static let queue = DispatchQueue(label: "snapshots", qos: .userInitiated)
    let camera: Camera
    private let done = DispatchGroup()
    private var result: (picture: Grey, at: DispatchTime)?

    init(_ camera: Camera, scale: CGFloat) {
        self.camera = camera
        done.enter()
        Self.queue.async { [self] in
            let at = DispatchTime.now()
            result = (try? camera.picture(scale: scale)).flatMap(Grey.init).map { ($0, at) }
            done.leave()
        }
    }

    func wait() -> (picture: Grey, at: DispatchTime)? {
        done.wait()
        return result
    }
}
