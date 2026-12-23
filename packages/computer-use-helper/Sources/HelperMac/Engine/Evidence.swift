import ApplicationServices
import HelperCore

/// The app before an action, to see afterwards whether the action did anything. A call that
/// returned success proves nothing: macOS says so for menu items that are switched off too.
struct Evidence {
    private struct Trace: Equatable {
        let windows: [ScreenWindow]
        let title: String
        let isEdited: Bool?
        let children: Int
        let focused: Element?
        let focusedText: String?
        let selection: CFRange?
        let item: [String]

        static func == (one: Trace, other: Trace) -> Bool {
            one.windows == other.windows && one.title == other.title && one.isEdited == other.isEdited && one.children == other.children
                && one.focused == other.focused && one.focusedText == other.focusedText && one.item == other.item
                && one.selection?.location == other.selection?.location && one.selection?.length == other.selection?.length
        }
    }

    private static let patience = 1.0
    private let place: Place
    private let element: Element?
    private let before: Trace
    private let picture: Grey?
    /// What moves by itself: animations, and the caret of a focused text.
    private let restless: Set<Int>

    init(_ place: Place, about element: Element?, work: Work) throws {
        self.place = place
        self.element = element
        before = Self.trace(place, element)
        let picture = Self.picture(place)
        self.picture = picture
        try work.pause(0.08)
        var restless = Self.picture(place).map { picture?.changes(to: $0) ?? [] } ?? []
        if let picture, let frame = before.focused?.frame, before.selection != nil {
            let scale = Self.scale(place)
            let inside = frame.offsetBy(dx: -place.area.minX, dy: -place.area.minY)
            restless.formUnion(picture.indices(in: inside.applying(.init(scaleX: scale, y: scale))))
        }
        self.restless = restless
    }

    /// Waits for a change, and says whether one came.
    func isThere(_ work: Work) throws -> Bool {
        let start = DispatchTime.now()
        var looks = 0
        while DispatchTime.now() < start + Self.patience {
            try work.pause(0.04)
            if Self.trace(place, element) != before { return true }
            looks += 1
            if looks % 4 == 0, hasNewPicture() { return true }
        }
        return hasNewPicture()
    }

    /// Like `isThere`, for a command that saves. It waits a little longer than the first change,
    /// because a panel slides in after its window noticed the command.
    func isSaved(_ work: Work) throws -> Bool {
        var end = DispatchTime.now() + Self.patience
        var isChanged = false
        while DispatchTime.now() < end {
            try work.pause(0.04)
            if FilePanel.isOpen(in: place) { throw EngineError.refused(.savePanel) }
            if !isChanged, Self.trace(place, element) != before {
                isChanged = true
                end = .now() + 0.4
            }
        }
        return isChanged || hasNewPicture()
    }

    private func hasNewPicture() -> Bool {
        guard let picture, let now = Self.picture(place) else { return false }
        return picture.changes(to: now).subtracting(restless).count >= 4
    }

    private static func scale(_ place: Place) -> CGFloat { min(0.5, 640 / max(place.area.width, 1)) }

    private static func picture(_ place: Place) -> Grey? {
        (try? place.camera?.picture(scale: scale(place))).flatMap(Grey.init)
    }

    private static func trace(_ place: Place, _ element: Element?) -> Trace {
        let focused = place.app.element(kAXFocusedUIElementAttribute)
        let isSecret = focused?.isSecure ?? false
        let item = element.flatMap(ElementReader.item)
        return Trace(
            windows: ScreenWindow.onScreen().filter { $0.pid == place.pid }, title: place.window.string(kAXTitleAttribute),
            isEdited: place.window.bool("AXIsEdited"),
            children: place.window.children.count, focused: focused,
            focusedText: isSecret ? nil : focused?.read(kAXValueAttribute).value as? String,
            selection: isSecret ? nil : focused?.selection,
            item: item.map { [$0.label, $0.value ?? "", "\($0.frame)", "\($0.isEnabled)"] } ?? [])
    }
}

extension Element {
    var selection: CFRange? {
        guard let value = read(kAXSelectedTextRangeAttribute).value as CFTypeRef?, CFGetTypeID(value) == AXValueGetTypeID()
        else { return nil }
        var range = CFRange()
        return AXValueGetValue(value as! AXValue, .cfRange, &range) ? range : nil
    }

    func select(_ range: CFRange) -> Bool {
        var range = range
        return AXValueCreate(.cfRange, &range).map { set(kAXSelectedTextRangeAttribute, $0) } ?? false
    }
}
