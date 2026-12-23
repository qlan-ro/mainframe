import ApplicationServices
import HelperCore

/// Scrolls without a pointer: by the area's scroll bars, or by asking the app to show an item that
/// lies about as far away.
struct Scroll {
    let place: Place
    let work: Work

    /// In points.
    func run(_ target: Target, dx: CGFloat, dy: CGFloat) throws -> Bool {
        guard case .element(let id) = target else { throw EngineError.refused(.notAllowed) }
        let element = try place.item(id).element
        try place.checkOwn(element)
        let area = element.enclosing(limit: 30) { $0.role == kAXScrollAreaRole }
        if let area, let moved = try moveBars(of: area, dx: dx, dy: dy) { return moved }
        return try showItem(around: element, dx: dx, dy: dy)
    }

    // MARK: Scroll bars

    /// `nil` when the area has no bars to move.
    private func moveBars(of area: Element, dx: CGFloat, dy: CGFloat) throws -> Bool? {
        guard let visible = area.frame else { return nil }
        let content = area.children.first { $0.role != kAXScrollBarRole }?.frame ?? .zero
        let moves = [
            Self.move(area.element(kAXVerticalScrollBarAttribute), by: dy, content.height - visible.height),
            Self.move(area.element(kAXHorizontalScrollBarAttribute), by: dx, content.width - visible.width),
        ]
        let wanted = zip(moves, [dy, dx]).filter { $0.1 != 0 }.map(\.0)
        let possible = wanted.compactMap(\.self)
        guard possible.count == wanted.count else { return nil }
        let changing = possible.filter { abs($0.to - $0.from) > 0.0001 }
        // Already at the end.
        if changing.isEmpty { throw EngineError.refused(.nothingChanged) }
        try work.willPost()
        for move in changing { move.bar.set(kAXValueAttribute, move.to as CFNumber) }
        for _ in 0..<25 {
            let isMoved = changing.allSatisfy { move in
                move.bar.number(kAXValueAttribute).map { abs($0 - move.from) > 0.00005 } ?? false
            }
            if isMoved { return true }
            try work.pause(0.02)
        }
        return false
    }

    private struct Move {
        let bar: Element
        let from: Double
        let to: Double
    }

    private static func move(_ bar: Element?, by distance: CGFloat, _ room: CGFloat) -> Move? {
        guard let bar, room > 0, let from = bar.number(kAXValueAttribute), bar.isSettable(kAXValueAttribute) else {
            return nil
        }
        return Move(bar: bar, from: from, to: Self.target(from, distance, room))
    }

    static func target(_ from: Double, _ distance: CGFloat, _ room: CGFloat) -> Double {
        min(1, max(0, from + distance / room))
    }

    // MARK: Showing an item

    private static let show = "AXScrollToVisible"
    private static let mostRead = 1_500

    /// Looks around `element` for the nearest container with something out of sight in that direction.
    private func showItem(around element: Element, dx: CGFloat, dy: CGFloat) throws -> Bool {
        var container: Element? = element
        for _ in 0..<30 {
            guard let current = container, current != place.window else { break }
            if let frame = current.frame {
                let items = try framed(in: current)
                let order = Self.nearest(items.map(\.frame), to: frame.intersection(place.area), dx: dx, dy: dy)
                let item = order.prefix(8).map { items[$0] }.first { $0.element.actions.contains(Self.show) }
                if let item { return try show(item.element, item.frame) }
            }
            container = current.element(kAXParentAttribute)
        }
        throw EngineError.refused(.nothingChanged)
    }

    private func show(_ element: Element, _ frame: CGRect) throws -> Bool {
        try work.willPost()
        AXUIElementPerformAction(element.ref, Self.show as CFString)
        for _ in 0..<40 {
            if let now = element.frame, !now.isNear(frame) { return true }
            try work.pause(0.02)
        }
        return false
    }

    private func framed(in container: Element) throws -> [(element: Element, frame: CGRect)] {
        var found: [(Element, CGRect)] = []
        var level = container.children
        for _ in 0..<3 where found.count < Self.mostRead {
            var next: [Element] = []
            for element in level.prefix(Self.mostRead) {
                try work.checkpoint()
                let values = element.read([kAXPositionAttribute, kAXSizeAttribute, kAXChildrenAttribute])
                if let frame = Element.frame(position: values[0], size: values[1]), !frame.isEmpty { found.append((element, frame)) }
                next += (values[2] as? [AXUIElement] ?? []).map(Element.init)
            }
            level = next
        }
        return found
    }

    /// The frames out of sight in the wanted direction, those nearest to the wanted distance first.
    static func nearest(_ frames: [CGRect], to visible: CGRect, dx: CGFloat, dy: CGFloat) -> [Int] {
        let isVertical = dy != 0
        let distance = isVertical ? dy : dx
        let (low, high) = isVertical ? (visible.minY, visible.maxY) : (visible.minX, visible.maxX)
        let away = frames.enumerated().compactMap { index, frame -> (Int, CGFloat)? in
            let (start, end) = isVertical ? (frame.minY, frame.maxY) : (frame.minX, frame.maxX)
            // How far the content has to move to show all of it.
            let needed = distance > 0 ? end - high : low - start
            return needed > 1 ? (index, needed) : nil
        }
        let wanted = abs(distance)
        return away.sorted { abs($0.1 - wanted) < abs($1.1 - wanted) }.map(\.0)
    }
}
