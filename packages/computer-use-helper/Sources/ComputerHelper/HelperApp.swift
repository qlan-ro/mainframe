import AppKit
import HelperCore
import HelperMac
import HelperUI
import os

/// Puts the parts together and quits when the desktop app is gone.
@MainActor final class HelperApp: NSObject, NSApplicationDelegate {
    private let arguments: Arguments
    private let folder: DataFolder
    private let log = Logger(subsystem: "ro.qlan.mainframe.computer-helper", category: "app")
    private let setup = SetupWindow()
    private let session: Session
    private var server: Server?
    private var screenLock: ScreenLock?
    private var desktopApp: (any DispatchSourceProcess)?
    private var endSignal: (any DispatchSourceSignal)?

    init(_ arguments: Arguments, _ folder: DataFolder) {
        self.arguments = arguments
        self.folder = folder
        let personWatch = PersonWatch()
        session = Session(
            Session.Parts(
                engine: MacEngine(), apps: MacApps(), panels: MacPanels(), sign: MacSign(),
                permissions: MacPermissions(personWatch: personWatch), clock: SystemClock(), vault: Self.vault))
        super.init()
        session.onSwitchedOn = { [weak self] in self?.introduce() }
        personWatch.acted = { [weak self] pid, isHolding in self?.session.personActed(in: pid, isHolding: isHolding) }
    }

    func applicationDidFinishLaunching(_: Notification) {
        quitWithDesktopApp()
        if ScreenLock.isLocked { session.screenLocked() }
        screenLock = ScreenLock { [weak self] isLocked in
            isLocked ? self?.session.screenLocked() : self?.session.screenUnlocked()
        }
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"
        let settings = Server.Settings(helperVersion: version, peer: Self.peer)
        let server = Server(folder: folder, settings: settings, session: session) { NSApp.terminate(nil) }
        do {
            try server.start()
        } catch {
            log.error("no socket: \(String(describing: error), privacy: .public)")
            return NSApp.terminate(nil)
        }
        self.server = server
        checkPermissions()
    }

    /// Opening the running helper again shows the setup window. Mainframe's settings do that.
    func applicationShouldHandleReopen(_: NSApplication, hasVisibleWindows _: Bool) -> Bool {
        setup.show(session.missing)
        return false
    }

    func applicationWillTerminate(_: Notification) {
        session.endEverythingForQuit()
        HeldInput.shared.releaseAll()
        server?.stop()
    }

    private static var vault: any Vault {
        #if DEVELOPMENT_ACCEPTS_ANY_DAEMON
            let id = Bundle.main.bundleIdentifier ?? "computer-helper"
            return FileVault(URL.applicationSupportDirectory.appending(path: "\(id)/kept.json"))
        #else
            return KeychainVault()
        #endif
    }

    private static var peer: any PeerCheck {
        #if DEVELOPMENT_ACCEPTS_ANY_DAEMON
            AnyDaemonOfThisLogin()
        #else
            SameTeamDaemon()
        #endif
    }

    /// Once, when something is missing. Later the person opens it from Mainframe's settings.
    private func introduce() {
        let key = "hasShownSetup"
        guard !session.missing.isEmpty, !UserDefaults.standard.bool(forKey: key) else { return }
        UserDefaults.standard.set(true, forKey: key)
        setup.show(session.missing)
    }

    /// macOS doesn't tell when a permission changes.
    private func checkPermissions() {
        session.checkPermissions()
        setup.update(session.missing)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.checkPermissions() }
    }

    private func quitWithDesktopApp() {
        let source = DispatchSource.makeProcessSource(identifier: arguments.desktopApp, eventMask: .exit, queue: .main)
        source.setEventHandler { MainActor.assumeIsolated { NSApp.terminate(nil) } }
        source.resume()
        desktopApp = source
        if kill(arguments.desktopApp, 0) != 0, errno == ESRCH { NSApp.terminate(nil) }

        signal(SIGTERM, SIG_IGN)
        let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        term.setEventHandler { MainActor.assumeIsolated { NSApp.terminate(nil) } }
        term.resume()
        endSignal = term
    }
}
