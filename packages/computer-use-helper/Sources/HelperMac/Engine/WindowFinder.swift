import ApplicationServices
import HelperCore

/// The approved app's front window and what belongs to it, as it was at one moment.
struct Place: @unchecked Sendable {
    let app: Element
    let pid: pid_t
    let window: Element
    /// The window first, then its sheets, menus and popovers, back to front.
    let windows: [ScreenWindow]
    let title: String
    /// In points. The image shows exactly this.
    let area: CGRect
    /// Pixels of the image per point.
    var scale: CGFloat = 1
    var elements: [String: Item] = [:]
    let memory: AppMemory
}

enum WindowFinder {
    static func find(_ memory: AppMemory) throws -> Place {
        let pid = memory.process.pid
        let app = Element.app(pid)
        let (list, error) = app.read(kAXWindowsAttribute)
        if error == .apiDisabled || error == .cannotComplete && !AXIsProcessTrusted() {
            throw EngineError.noAccess(.accessibility)
        }
        let listed = (list as? [AXUIElement] ?? []).map(Element.init)
        let onScreen = ScreenWindow.onScreen()
        let front = [app.element(kAXMainWindowAttribute), app.element(kAXFocusedWindowAttribute)].compactMap(\.self)
        for candidate in front + listed {
            guard let window = topLevel(candidate), window.bool(kAXMinimizedAttribute) != true,
                let frame = window.frame else { continue }
            let title = window.string(kAXTitleAttribute)
            guard let shown = match(frame, title, pid, in: onScreen) else { continue }
            let others = listed.filter { $0 != window }.compactMap(\.frame)
            let windows = [shown] + attached(to: shown, in: onScreen, others: others, parts: parts(of: window))
            let area = windows.dropFirst().reduce(shown.frame) { $0.union($1.frame) }
            return Place(app: app, pid: pid, window: window, windows: windows, title: title, area: area, memory: memory)
        }
        // A page nobody can see stops drawing, and its picture and its keys would be from before.
        let isHidden = app.bool(kAXHiddenAttribute) == true
            || !listed.isEmpty && listed.allSatisfy { $0.bool(kAXMinimizedAttribute) == true }
        throw EngineError.refused(isHidden ? .appHidden : .noWindow)
    }

    /// Whether the same windows are still where `place` says.
    static func check(_ place: Place) throws {
        let now = try find(place.memory)
        let isSame = now.window == place.window && now.windows.count == place.windows.count
            && zip(now.windows, place.windows).allSatisfy { $0.id == $1.id && $0.frame == $1.frame }
        if !isSame { throw EngineError.refused(.windowChanged) }
    }

    private static func topLevel(_ element: Element) -> Element? {
        element.enclosing { $0.role == kAXWindowRole }
    }

    static func match(_ frame: CGRect, _ title: String, _ pid: pid_t, in windows: [ScreenWindow]) -> ScreenWindow? {
        let same = windows.filter { $0.pid == pid && $0.layer < menuLayer && $0.frame.isNear(frame) }
        return same.first { $0.title == title } ?? same.first
    }

    /// The app's windows above `window` that aren't windows of their own: menus by their level,
    /// sheets and popovers because an element of the window sits in them.
    static func attached(
        to window: ScreenWindow, in windows: [ScreenWindow], others: [CGRect], parts: [CGRect]
    ) -> [ScreenWindow] {
        let above = windows.prefix { $0.id != window.id }.filter { $0.pid == window.pid }
        return above.filter { candidate in
            if candidate.layer >= menuLayer { return candidate.layer == menuLayer }
            guard !others.contains(where: candidate.frame.isNear) else { return false }
            return parts.contains { candidate.frame.insetBy(dx: -1, dy: -1).contains($0) }
        }.reversed()
    }

    private static let menuLayer = Int(CGWindowLevelForKey(.popUpMenuWindow))

    private static func parts(of window: Element) -> [CGRect] {
        window.children.filter { [kAXSheetRole, kAXPopoverRole].contains($0.role) && !FilePanel.owns($0) }
            .compactMap(\.frame)
    }
}

/// Open and save panels belong to macOS. They show files of the whole Mac, so nothing in them is
/// shown or operated.
enum FilePanel {
    static func isOpen(in place: Place) -> Bool {
        let sheets = place.window.children.filter { $0.role == kAXSheetRole }
        return (sheets + place.app.elements(kAXWindowsAttribute)).contains(where: owns)
    }

    static func owns(_ element: Element) -> Bool {
        owns(element, identifier: element.read(kAXIdentifierAttribute).value, app: nil)
    }

    /// `app` is the process whose own elements need no look at their executable.
    static func owns(_ element: Element, identifier: Any?, app: pid_t?) -> Bool {
        if ["open-panel", "save-panel"].contains(identifier as? String) { return true }
        let pid = element.pid
        return pid != app && pid.executable?.lowercased().contains("openandsavepanelservice") == true
    }
}

extension CGRect {
    func isNear(_ other: CGRect) -> Bool {
        let pairs = [(minX, other.minX), (minY, other.minY), (width, other.width), (height, other.height)]
        return pairs.allSatisfy { abs($0 - $1) <= 1.5 }
    }
}
