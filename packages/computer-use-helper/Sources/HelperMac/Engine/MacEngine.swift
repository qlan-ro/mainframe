import ApplicationServices
import Foundation
import HelperCore

/// Reads and operates one app through macOS's accessibility interface and events posted to that app.
public final class MacEngine: Engine, @unchecked Sendable {
    private let lock = NSLock()
    private var known: AppMemory?

    public init() {}

    public func hasAccess(to app: ProcessName) -> Bool {
        let element = Element.app(app.pid)
        let (role, error) = element.read(kAXRoleAttribute)
        guard error == .success, role is String, element.read(kAXWindowsAttribute).error == .success else { return false }
        // Both kinds need two seconds for it, mostly gone by the time the agent looks.
        let memory = memory(of: app)
        if let path = app.pid.executable, WebPage.isChromium(executable: path) { _ = memory.requestFullDescription() }
        return true
    }

    public func look(at app: ProcessName, _ request: LookRequest, work: Work) throws -> Look {
        let memory = memory(of: app)
        try Camera.checkAccess()
        let end = DispatchTime.now() + 1.2
        while true {
            do {
                return try look(request, memory, work)
            } catch EngineError.refused(let reason) where [.windowChanged, .noWindow].contains(reason) {
                // One that opens, closes or slides in is somewhere else a moment later.
                guard DispatchTime.now() < end else { throw EngineError.refused(reason) }
                try work.pause(0.03)
            }
        }
    }

    private func look(_ request: LookRequest, _ memory: AppMemory, _ work: Work) throws -> Look {
        let (found, reading) = try settled(memory, isAfterAct: request.isAfterAct, work)
        var place = found
        memory.focus.note(reading.items.first(where: \.isFocused)?.element ?? place.focused)
        var image: Seen.Image?
        if request.wantsImage || reading.needsImage {
            image = Picture.encode(try memory.camera(for: place).picture(scale: place.scale))
            if image == nil { throw EngineError.refused(.other) }
        }
        // A new window grows or slides into its place.
        if place.windows.map(\.id) != memory.windows { try work.pause(0.12) }
        try WindowFinder.check(place)
        memory.windows = place.windows.map(\.id)
        memory.content = reading.content
        memory.awaited = nil
        let offset = Int(clamping: request.offset)
        let items = ElementReader.fit(reading.items, offset: offset)
        let truncated = reading.isTruncated || reading.items.count - offset > items.count
        let names = memory.names.name(items)
        place.elements = Dictionary(zip(names, items), uniquingKeysWith: { first, _ in first })
        let shown = zip(names, items).map { $1.shown(as: $0, in: place) }
        let observation = Seen(
            observationId: request.observationId, truncated: truncated, image: image, elements: shown)
        memory.rest(at: place, isLook: true)
        return Look(observation: observation, place: place)
    }

    /// Reads the window once the app has come to rest, and again when it changed meanwhile.
    private func settled(_ memory: AppMemory, isAfterAct: Bool, _ work: Work) throws -> (Place, ElementReader.Reading) {
        let start = DispatchTime.now()
        let isElectron = memory.isElectron
        let awaited = isAfterAct ? memory.awaited : nil
        while true {
            // A browser passes on what its page did a little later.
            if isAfterAct { try memory.quiet(for: memory.hasPage ? 0.1 : 0.05, until: start + 0.5, work) }
            let place = try find(memory)
            let mark = memory.signals.mark
            let reading = try ElementReader.read(place, work: work)
            let now = DispatchTime.now()
            // A page describes itself only after somebody asked, and until then its window looks empty.
            let isEmpty = isElectron ? !reading.hasPage : !reading.items.contains(where: ElementReader.isControl)
            let isWaiting = isEmpty && !memory.empty.contains(place.window) && now < start + (isElectron ? 2.5 : 1)
            let isChrome = !isElectron && reading.page.map(WebPage.isChromium) ?? false
            let isToldLater = (isElectron || isChrome && memory.requestFullDescription()) && reading.hasUntoldState
            let isPartial = reading.isLoading && now < start + 1.5 || isToldLater && now < start + 2.5
            let isOld = awaited.map { !reading.content.isNews(since: $0.content, afterKey: $0.isKey) } ?? false
            if isWaiting || isPartial || isOld && now < start + 0.6 {
                try work.pause(0.02)
            } else if !isAfterAct || memory.signals.mark == mark || now > start + 0.5 {
                memory.hasPage = reading.hasPage
                memory.isWebKit = reading.hasPage && !isElectron && !isChrome
                if isEmpty { memory.empty.insert(place.window) }
                return (place, reading)
            }
        }
    }

    public func leave() { lock.withLock { known = nil } }

    private func find(_ memory: AppMemory) throws -> Place {
        var place = try WindowFinder.find(memory)
        // One pixel for a point is as much as text needs to be read.
        place.scale = min(1, CGFloat(Limits.imageEdge) / max(place.area.width, place.area.height))
        return place
    }

    private func memory(of app: ProcessName) -> AppMemory {
        lock.withLock {
            if let known, known.process == app { return known }
            let new = AppMemory(app)
            known = new
            return new
        }
    }

    public func perform(_ action: Action, in look: Look, work: Work) throws -> Bool {
        guard let place = look.place as? Place else { throw EngineError.refused(.windowChanged) }
        try WindowFinder.check(place)
        let memory = place.memory
        let content = shouldChange(action, in: place) ? try contentNow(place, work) : nil
        memory.beginAction()
        defer { memory.rest(at: place, isLook: false) }
        memory.awaited = nil
        let isDone = try run(action, in: place, work)
        if isDone, let content { memory.awaited = (content, isKey(action)) }
        return isDone
    }

    /// Read again only when an action before may have changed it since the look.
    private func contentNow(_ place: Place, _ work: Work) throws -> Content {
        place.memory.isUsed ? try ElementReader.read(place, work: work).content : place.memory.content
    }

    private func isKey(_ action: Action) -> Bool { if case .key = action { true } else { false } }

    /// Whether the action is meant to do more than what it is checked for itself.
    private func shouldChange(_ action: Action, in place: Place) -> Bool {
        switch action {
        // The file answers for that one.
        case .key(let key, let modifiers): !Shortcuts.isSave(key, modifiers)
        case .press(.element(let id)): place.elements[id].map { ElementReader.pressed.contains($0.role) } ?? false
        default: false
        }
    }

    private func run(_ action: Action, in place: Place, _ work: Work) throws -> Bool {
        switch action {
        case .press(let target): return try Press(place: place, work: work).run(target)
        case .setText(let id, let text): return try SetText(place: place, work: work).run(id, text)
        case .key(let key, let modifiers): return try PressKey(place: place, work: work).run(key, modifiers)
        case .scroll(let target, let dx, let dy):
            return try Scroll(place: place, work: work).run(target, dx: CGFloat(dx) / place.scale, dy: CGFloat(dy) / place.scale)
        case .unknown: throw EngineError.refused(.notAllowed)
        }
    }
}

extension Place {
    /// The element of the look, when it is still what it was.
    func item(_ id: String) throws -> Item {
        guard let seen = elements[id], let now = ElementReader.item(seen.element) else {
            throw EngineError.refused(.elementGone)
        }
        guard now.isSame(as: seen, orDisabled: true), now.frame.isNear(seen.frame) else {
            throw EngineError.refused(.elementGone)
        }
        guard now.isEnabled else { throw EngineError.refused(.notAllowed) }
        return now
    }

    /// Has to come right before a press: the person's yes was for what `item` said then.
    func checkUnchanged(_ item: Item) throws {
        guard ElementReader.item(item.element)?.isSame(as: item) == true else { throw EngineError.refused(.elementGone) }
    }

    /// Throws when `element` sits in a file panel, which belongs to macOS.
    func checkOwn(_ element: Element) throws {
        var next: Element? = element
        for _ in 0..<30 {
            guard let current = next else { return }
            let values = current.read([kAXIdentifierAttribute, kAXParentAttribute])
            if FilePanel.owns(current, identifier: values[0], app: pid) { throw EngineError.refused(.notAllowed) }
            next = Element.element(values[1])
        }
    }
}
