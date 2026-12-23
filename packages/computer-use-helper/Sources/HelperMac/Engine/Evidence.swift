import ApplicationServices
import Foundation
import HelperCore

/// The app before an action, to see afterwards whether the action did anything. A call that
/// returned success proves nothing: macOS says so for menu items that are switched off too.
struct Evidence {
    private struct Trace: Equatable {
        let windows: [ScreenWindow]
        let title: String
        let isEdited: Bool?
        let file: SavedFile?
        let children: Int
        let focused: Element?
        let focusedText: String?
        let selection: CFRange?
        let item: [String]

        static func == (one: Trace, other: Trace) -> Bool {
            one.windows == other.windows && one.title == other.title && one.isEdited == other.isEdited && one.file == other.file && one.children == other.children
                && one.focused == other.focused && one.focusedText == other.focusedText && one.item == other.item
                && one.selection?.location == other.selection?.location && one.selection?.length == other.selection?.length
        }
    }

    private let place: Place
    /// The app's other windows, which may change for their own reasons.
    private let others: Set<CGWindowID>
    private let element: Element?
    private let isPress: Bool
    private let before: Trace
    private let picture: Grey?
    /// What moves by itself.
    private let moving: Set<Int>
    /// Whether `moving` was watched for long enough.
    private let isMovingKnown: Bool
    /// Where a change proves nothing.
    private let uncertain: [CGRect]
    private let start: DispatchTime

    /// After a press, the focus moving to `element` doesn't count: it comes without any effect too.
    init(_ place: Place, about element: Element? = nil, isPress: Bool = false, work: Work) throws {
        self.place = place
        self.element = element
        self.isPress = isPress
        let memory = place.memory
        // The rest of what the action before did must not count for this one.
        try memory.quiet(for: 0.04, until: .now() + 0.3, work)
        let earlier = memory.idlePicture(of: place)
        // Taken while the app is asked how it is.
        let snapshot = (try? memory.camera(for: place)).map { Snapshot($0, scale: Self.scale(place)) }
        others = ScreenWindow.others(of: place.pid, than: place.windows, in: ScreenWindow.onScreen())
        before = Self.trace(place, others, element, isPress)
        uncertain = Self.uncertain(place, element, before, isPress).map { Self.pixels($0, in: place) }
        let taken = snapshot?.wait()
        picture = taken?.picture
        let changed = if let earlier, let picture { picture.changes(to: earlier.picture) } else { Set<Int>() }
        // Most of it can't be an animation. Something came in since then, such as the rest of a page.
        let isUsable = changed.count * 4 < picture?.pixels.count ?? 0
        moving = isUsable ? changed : []
        isMovingKnown = if let earlier, let taken { isUsable && taken.at >= earlier.at + 0.08 } else { false }
        start = .now()
    }

    /// Waits for a change, and says whether one came. The app is asked first. A picture is taken only
    /// when it says nothing, for a change nobody but the eye can see.
    func isThere(_ work: Work, within patience: Double = 1, isSave: Bool = false) throws -> Bool {
        if isSave { return try isSaved(work, within: patience) }
        let end = DispatchTime.now() + patience
        var nextPicture = DispatchTime.now() + 0.12
        while DispatchTime.now() < end {
            try work.pause(0.005)
            if hasSignal() || Self.trace(place, others, element, isPress) != before { return true }
            guard DispatchTime.now() > nextPicture else { continue }
            if try hasNewPicture(work) { return true }
            nextPicture = .now() + 0.12
        }
        return try hasNewPicture(work)
    }

    /// The document's file has to be a new one, or else a window that knows whether it is edited has to
    /// say that it no longer is. Any other change may be the late effect of the action before. The end comes a little after the first change, because
    /// a panel slides in after its window noticed the command.
    private func isSaved(_ work: Work, within patience: Double) throws -> Bool {
        var end = DispatchTime.now() + patience
        var isChanged = false
        var wasEdited = before.isEdited == true
        while DispatchTime.now() < end {
            try work.pause(0.04)
            if FilePanel.isOpen(in: place) { throw EngineError.refused(.savePanel) }
            let now = Self.trace(place, others, element, isPress)
            if now.isEdited == true { wasEdited = true }
            let isDone = if let file = before.file { now.file != file } else {
                now.isEdited == nil ? now != before : wasEdited && now.isEdited == false
            }
            guard !isChanged, isDone else { continue }
            isChanged = true
            end = .now() + 0.4
        }
        return try isChanged || before.file == nil && before.isEdited == nil && hasNewPicture(work)
    }

    /// Not from another window of the app, which may change for its own reasons.
    private func hasSignal() -> Bool {
        place.memory.signals.changed(since: start).contains { $0 == place.window || $0.element(kAXWindowAttribute) == place.window }
    }

    private func hasNewPicture(_ work: Work) throws -> Bool {
        guard let picture, let now = Self.picture(place) else { return false }
        func isEnough(_ changed: Set<Int>) -> Bool {
            changed.lazy.filter { index in !uncertain.contains { picture.isIn($0, index) } }.prefix(4).count == 4
        }
        let changed = picture.changes(to: now).subtracting(moving)
        guard isEnough(changed), !isMovingKnown else { return isEnough(changed) }
        // What still moves may have done so before the action too.
        try work.pause(0.08)
        return Self.picture(place).map { isEnough(changed.subtracting(now.changes(to: $0))) } ?? false
    }

    private static func pixels(_ frame: CGRect, in place: Place) -> CGRect {
        let inside = frame.offsetBy(dx: -place.area.minX, dy: -place.area.minY)
        return inside.applying(.init(scaleX: scale(place), y: scale(place)))
    }

    static func scale(_ place: Place) -> CGFloat { min(1, 1_000 / max(place.area.width, place.area.height, 1)) }

    private static func picture(_ place: Place) -> Grey? {
        (try? place.memory.camera(for: place).picture(scale: scale(place))).flatMap(Grey.init)
    }

    /// Where a change proves nothing: focus rings that come and go, and a text with a caret.
    private static func uncertain(_ place: Place, _ element: Element?, _ before: Trace, _ isPress: Bool) -> [CGRect] {
        if isPress { return [place.focused, element].compactMap { $0?.frame?.insetBy(dx: -6, dy: -6) } }
        return before.selection == nil ? [] : [before.focused?.frame].compactMap(\.self)
    }

    private static func trace(_ place: Place, _ others: Set<CGWindowID>, _ element: Element?, _ isPress: Bool) -> Trace {
        let focused = isPress ? nil : place.focused
        let isSecret = focused?.isSecure ?? false
        let item = element.flatMap(ElementReader.item)
        return Trace(
            windows: ScreenWindow.onScreen().filter { $0.pid == place.pid && !others.contains($0.id) },
            title: place.window.string(kAXTitleAttribute),
            isEdited: place.window.bool("AXIsEdited"), file: SavedFile(of: place.window),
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

/// The file behind a window, as it is on the disk. Saving changes it or puts another in its place.
private struct SavedFile: Equatable {
    let number: ino_t
    let changed: Double

    init?(of window: Element) {
        guard let url = URL(string: window.string(kAXDocumentAttribute)), url.isFileURL else { return nil }
        var status = stat()
        guard stat(url.path(percentEncoded: false), &status) == 0 else { return nil }
        number = status.st_ino
        changed = Double(status.st_mtimespec.tv_sec) + Double(status.st_mtimespec.tv_nsec) / 1e9
    }
}
