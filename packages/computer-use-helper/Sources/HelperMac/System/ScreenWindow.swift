import CoreGraphics
import Foundation

/// One window as the window server lists it: front to back, in points from the top left corner of
/// the main display.
struct ScreenWindow: Equatable, Sendable {
    let id: CGWindowID
    let pid: pid_t
    let frame: CGRect
    let layer: Int
    let title: String

    init(id: CGWindowID, pid: pid_t, frame: CGRect, layer: Int = 0, title: String = "") {
        self.id = id
        self.pid = pid
        self.frame = frame
        self.layer = layer
        self.title = title
    }

    /// `nil` for one nobody can see.
    init?(_ info: [CFString: Any]) {
        guard let id = info[kCGWindowNumber] as? Int, let pid = info[kCGWindowOwnerPID] as? Int,
            let bounds = info[kCGWindowBounds] as? NSDictionary, let frame = CGRect(dictionaryRepresentation: bounds),
            (info[kCGWindowAlpha] as? Double ?? 1) > 0.01, frame.width > 1, frame.height > 1
        else { return nil }
        self.init(
            id: CGWindowID(id), pid: pid_t(pid), frame: frame, layer: info[kCGWindowLayer] as? Int ?? 0,
            title: info[kCGWindowName] as? String ?? "")
    }

    static func onScreen() -> [ScreenWindow] {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
        return (list as? [[CFString: Any]] ?? []).compactMap(ScreenWindow.init)
    }

    /// The windows of `pid` that were there beside `own`. One that opens later isn't among them.
    static func others(of pid: pid_t, than own: [ScreenWindow], in windows: [ScreenWindow]) -> Set<CGWindowID> {
        Set(windows.filter { $0.pid == pid }.map(\.id)).subtracting(own.map(\.id))
    }

    /// What a click at `point` would hit. The pointer itself is a window too.
    static func top(at point: CGPoint, in windows: [ScreenWindow]) -> ScreenWindow? {
        let cursor = Int(CGWindowLevelForKey(.cursorWindow))
        return windows.first { $0.layer < cursor && $0.frame.contains(point) }
    }
}
