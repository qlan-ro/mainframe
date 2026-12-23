import ApplicationServices
import HelperCore

/// Reads and operates one app through macOS's accessibility interface and events posted to that app.
public final class MacEngine: Engine {
    public init() {}

    public func hasAccess(to app: ProcessName) -> Bool {
        let element = Element.app(app.pid)
        WebPage.request(from: element)
        let (role, error) = element.read(kAXRoleAttribute)
        return error == .success && role is String && element.read(kAXWindowsAttribute).error == .success
    }

    public func look(at app: ProcessName, observationId: String, work: Work) throws -> Look {
        var place = try WindowFinder.find(app.pid)
        try WebPage.wait(in: place, work)
        let camera = try Camera(place)
        place.camera = camera
        place.scale = camera.scale
        let image = Picture.encode(try camera.picture(scale: place.scale))
        let (items, isTruncated) = try read(place, work)
        try WindowFinder.check(place)
        guard let image else { throw EngineError.refused(.other) }
        var shown: [Seen.Element] = []
        for (index, item) in items.enumerated() {
            let id = "e\(index + 1)"
            place.elements[id] = item
            shown.append(item.shown(as: id, in: place))
        }
        let observation = Seen(
            observationId: observationId, truncated: isTruncated, image: image, elements: shown)
        return Look(observation: observation, place: place)
    }

    /// A WebKit page describes itself only after somebody asked, and until then its window looks empty.
    private func read(_ place: Place, _ work: Work) throws -> (items: [Item], isTruncated: Bool) {
        let end = DispatchTime.now() + 1
        while true {
            let read = try ElementReader.items(in: place, work: work)
            if read.items.contains(where: ElementReader.isControl) || DispatchTime.now() > end { return read }
            try work.pause(0.1)
        }
    }

    public func perform(_ action: Action, in look: Look, work: Work) throws -> Bool {
        guard let place = look.place as? Place else { throw EngineError.refused(.windowChanged) }
        try WindowFinder.check(place)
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
        let isSame = now.axRole == seen.axRole && now.label == seen.label && now.isSecure == seen.isSecure
            && now.frame.isNear(seen.frame)
        guard isSame else { throw EngineError.refused(.elementGone) }
        guard now.isEnabled else { throw EngineError.refused(.notAllowed) }
        return now
    }

    /// Throws when `element` sits in a file panel, which belongs to macOS.
    func checkOwn(_ element: Element) throws {
        if element.enclosing(limit: 30, FilePanel.owns) != nil { throw EngineError.refused(.notAllowed) }
    }
}
