import AppKit

/// Whether another program's window lies over one of the helper's panels. Such a window can let
/// clicks through, so the person would answer a panel they can't see or read.
public enum PanelCover {
    /// What macOS itself draws over everything: the pointer, the menu bar, the Dock and banners.
    private static let system: Set<String> = [
        "/System/Library/PrivateFrameworks/SkyLight.framework/Versions/A/Resources/WindowServer",
        "/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter",
        "/System/Library/CoreServices/Dock.app/Contents/MacOS/Dock",
        "/System/Library/CoreServices/NotificationCenter.app/Contents/MacOS/NotificationCenter",
        "/System/Library/CoreServices/SystemUIServer.app/Contents/MacOS/SystemUIServer",
        "/System/Library/CoreServices/WindowManager.app/Contents/MacOS/WindowManager",
        "/System/Library/CoreServices/loginwindow.app/Contents/MacOS/loginwindow",
    ]

    /// The name of what covers the window with this number. `nil` when nothing does.
    @MainActor public static func name(over window: Int) -> String? {
        let cover = ScreenWindow.cover(of: CGWindowID(window), in: ScreenWindow.onScreen()) { pid in
            pid == getpid() || pid.executable.map(system.contains) == true
        }
        switch cover {
        case .none: return nil
        case .unseen: return "Another window"
        case .window(let window):
            let app = NSRunningApplication(processIdentifier: window.pid)?.localizedName
            return app ?? window.pid.executable.map { ($0 as NSString).lastPathComponent } ?? "Another app"
        }
    }
}

extension ScreenWindow {
    enum Cover: Equatable {
        case none
        /// The window isn't on the screen at all.
        case unseen
        case window(ScreenWindow)
    }

    static func cover(of id: CGWindowID, in windows: [ScreenWindow], isHarmless: (pid_t) -> Bool) -> Cover {
        guard let own = windows.first(where: { $0.id == id }) else { return .unseen }
        let above = windows.prefix { $0.id != id }
        return above.first { $0.frame.intersects(own.frame) && !isHarmless($0.pid) }.map(Cover.window) ?? .none
    }
}
