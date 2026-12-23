import AppKit
import HelperCore

/// macOS switches menu commands off while an app is in the background. So the app comes to the
/// front for one command, in plain sight, and what was in front comes back.
enum FrontSwitch {
    static func run<Value>(_ place: Place, _ work: Work, _ body: () throws -> Value) throws -> Value {
        guard let front = frontApp(), front.processIdentifier != place.pid else { return try body() }
        try work.checkpoint()
        AXUIElementPerformAction(place.window.ref, kAXRaiseAction as CFString)
        place.app.set("AXFrontmost", kCFBooleanTrue)
        defer { giveBack(to: front, from: place, work) }
        for _ in 0..<50 where frontApp()?.processIdentifier != place.pid { try work.pause(0.01) }
        guard frontApp()?.processIdentifier == place.pid else { throw EngineError.refused(.other) }
        // The menu needs a moment to switch its items on.
        try work.pause(0.12)
        try WindowFinder.check(place)
        return try body()
    }

    /// Safari comes forward by itself when one of its fields gets the focus.
    static func undoing<Value>(_ place: Place, _ work: Work, _ body: () throws -> Value) rethrows -> Value {
        let front = frontApp()
        defer { if let front, front.processIdentifier != place.pid { giveBack(to: front, from: place, work) } }
        return try body()
    }

    /// Unless the person is in the app now or went somewhere else meanwhile.
    private static func giveBack(to front: NSRunningApplication, from place: Place, _ work: Work) {
        insist(while: { !work.isPersonThere && frontApp()?.processIdentifier == place.pid }, work) {
            // Not through accessibility: macOS would ask the person about that app too.
            DispatchQueue.main.sync {
                let approved = NSRunningApplication(processIdentifier: place.pid)
                _ = approved.map { front.activate(from: $0) } ?? front.activate()
            }
        }
    }

    /// One request is sometimes ignored for about a second. After a stop there is only the first one.
    static func insist(while isWanted: () -> Bool, _ work: Work, _ request: () -> Void) {
        for _ in 0..<12 {
            guard isWanted() else { return }
            request()
            for _ in 0..<15 where !work.isOver && isWanted() { usleep(10_000) }
            if work.isOver { return }
        }
    }

    /// Kept up to date by the main run loop only.
    private static func frontApp() -> NSRunningApplication? {
        DispatchQueue.main.sync { NSWorkspace.shared.frontmostApplication }
    }
}
