import AppKit
import HelperCore

/// The apps on this Mac: which one is meant, opening it, and noticing its end.
public final class MacApps: Apps {
    private let workspace = NSWorkspace.shared
    /// The last one in front comes last.
    private var frontOrder: [pid_t] = []
    private var watched: [any DispatchSourceProcess] = []
    private var observer: (any NSObjectProtocol)?

    public init() {
        observer = workspace.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
        ) { [weak self] note in
            let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            guard let pid = app?.processIdentifier else { return }
            MainActor.assumeIsolated {
                self?.frontOrder.removeAll { $0 == pid }
                self?.frontOrder.append(pid)
            }
        }
    }

    public func find(_ target: AppTarget) async -> Found {
        guard let bundle = bundle(for: target) else { return .notFound }
        if let running = latest(of: matching(target, bundle)) { return await describe(running) }
        let webApps = webApps
        return await Task.detached { Self.describe(bundle, process: nil, webApps: webApps) }.value
    }

    public func open(_ app: MacApp) async -> MacApp? {
        guard let running = await Self.launch(URL(filePath: app.path)) else { return nil }
        for _ in 0..<100 where !running.isFinishedLaunching {
            try? await Task.sleep(for: .milliseconds(100))
        }
        guard running.isFinishedLaunching, !running.isTerminated, case .app(let opened) = await describe(running) else {
            return nil
        }
        return opened
    }

    nonisolated private static func launch(_ url: URL) async -> NSRunningApplication? {
        let options = NSWorkspace.OpenConfiguration()
        options.activates = false
        return try? await NSWorkspace.shared.openApplication(at: url, configuration: options)
    }

    public func change(of app: MacApp) -> TargetChange? {
        guard let process = app.process, process.pid.startedAt == process.startedAt else { return .quit }
        return CodeIdentity.running(process.pid)?.hash == app.codeHash ? nil : .replaced
    }

    public func watch(_ app: MacApp, changed: @escaping @MainActor () -> Void) {
        unwatch()
        guard let pid = app.process?.pid else { return }
        let source = DispatchSource.makeProcessSource(identifier: pid, eventMask: [.exit, .exec], queue: .main)
        source.setEventHandler { MainActor.assumeIsolated(changed) }
        source.resume()
        watched = [source]
    }

    public func unwatch() {
        for source in watched { source.cancel() }
        watched = []
    }

    // MARK: Which app

    private func bundle(for target: AppTarget) -> URL? {
        switch target {
        case .bundleId(let id): workspace.urlForApplication(withBundleIdentifier: id)
            ?? workspace.runningApplications.first { $0.bundleIdentifier?.lowercased() == id.lowercased() }?.bundleURL
        case .path(let path):
            path.hasPrefix("/") && URL(filePath: path).infoPlist?["CFBundleIdentifier"] is String ? URL(filePath: path) : nil
        case .unknown: nil
        }
    }

    private func matching(_ target: AppTarget, _ bundle: URL) -> [NSRunningApplication] {
        workspace.runningApplications.filter { app in
            guard !app.isTerminated else { return false }
            if case .bundleId(let id) = target { return app.bundleIdentifier?.lowercased() == id.lowercased() }
            return app.bundleURL?.resolvingSymlinksInPath().path == bundle.resolvingSymlinksInPath().path
        }
    }

    private func latest(of apps: [NSRunningApplication]) -> NSRunningApplication? {
        let ranked = apps.map { app in
            let pid = app.processIdentifier
            return (app: app, front: frontOrder.firstIndex(of: pid) ?? -1, startedAt: pid.startedAt ?? 0)
        }
        return ranked.max { ($0.front, $0.startedAt) < ($1.front, $1.startedAt) }?.app
    }

    private func describe(_ app: NSRunningApplication) async -> Found {
        let pid = app.processIdentifier
        guard let url = app.bundleURL, let startedAt = pid.startedAt else { return .notFound }
        let process = ProcessName(pid: pid, startedAt: startedAt)
        let webApps = webApps
        return await Task.detached { Self.describe(url, process: process, webApps: webApps) }.value
    }

    private var webApps: Set<String> {
        let links = ["http://example.com", "https://example.com"].compactMap(URL.init)
        return Set(links.flatMap(workspace.urlsForApplications).map { $0.resolvingSymlinksInPath().path })
    }

    /// Reads the signature from the disk, so never on the main thread.
    nonisolated static func describe(_ url: URL, process: ProcessName?, webApps: Set<String>) -> Found {
        let app = url.resolvingSymlinksInPath()
        let path = app.path
        guard let plist = app.infoPlist, let bundleId = plist["CFBundleIdentifier"] as? String else { return .notFound }
        var file = CodeIdentity(path: path)
        if file.developer != nil, !file.bundleIds.contains(bundleId) {
            // They signed the code, but not that it is this app.
            file.developer = nil
            file.signer = nil
        }
        let running = process.flatMap { CodeIdentity.running($0.pid) }
        let claimed = file.bundleIds.union(running?.bundleIds ?? []).union([bundleId]).union(surroundingIds(of: url, bundleId))
        var kinds = [AppKind(plist, of: app, webApps: webApps)]
        if let url = running?.url, let plist = url.infoPlist { kinds.append(AppKind(plist, of: url, webApps: webApps)) }
        if claimed.contains(where: Blocked.contains) || kinds.contains(where: \.isBlocked) || isPartOfMacOS(path) {
            return .blocked
        }
        let isOtherVersion = running.map {
            !file.hashes.contains($0.hash ?? Data()) && file.isOtherVersion($0.developer, $0.bundleIds)
        }
        let names = [plist["CFBundleDisplayName"], plist["CFBundleName"]].compactMap { $0 as? String }
        return .app(
            MacApp(
                name: names.first { !$0.isEmpty } ?? url.deletingPathExtension().lastPathComponent, bundleId: bundleId, path: path,
                signer: file.signer, codeHash: running?.hash, fileHashes: file.hashes, identity: file.identity,
                isOtherVersion: isOtherVersion ?? false, isBrowser: kinds.contains(where: \.isBrowser), process: process))
    }

    /// The Dock, the installer and everything else that acts for macOS itself. Finder is an app for people.
    nonisolated static func isPartOfMacOS(_ path: String) -> Bool {
        let folder = "/system/library/coreservices/"
        let path = path.lowercased()
        return path.hasPrefix(folder) && path != folder + "finder.app"
    }

    /// The iOS Simulator, and Device Hub, which shows it since Xcode 27. Both are in Xcode and stay allowed.
    nonisolated private static let simulators = ["com.apple.iphonesimulator", "com.apple.dt.devices"]

    /// A helper app inside a blocked one is that app too.
    nonisolated private static func surroundingIds(of url: URL, _ bundleId: String) -> [String] {
        if simulators.contains(bundleId.lowercased()) { return [] }
        var ids: [String] = []
        var folder = url.resolvingSymlinksInPath().deletingLastPathComponent()
        while folder.path != "/" {
            if folder.pathExtension == "app", let id = folder.infoPlist?["CFBundleIdentifier"] as? String { ids.append(id) }
            folder.deleteLastPathComponent()
        }
        return ids
    }
}
