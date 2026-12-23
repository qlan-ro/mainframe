import ApplicationServices
import HelperCore

struct Scroll {
    let place: Place
    let work: Work

    /// In points.
    func run(_ target: Target, dx: CGFloat, dy: CGFloat) throws -> Bool {
        let (element, point) = try find(target)
        if let element { try place.checkOwn(element) }
        let area = element?.enclosing(limit: 30) { $0.role == kAXScrollAreaRole }
        if let area, let moved = try moveBars(of: area, dx: dx, dy: dy) { return moved }
        let evidence = try Evidence(place, about: element, work: work)
        try place.checkFree(point)
        try AppInput(place.pid).scroll(dx: dx, dy: dy, at: point, work)
        return try evidence.isThere(work)
    }

    private func find(_ target: Target) throws -> (Element?, CGPoint) {
        switch target {
        case .element(let id):
            let item = try place.item(id)
            let visible = item.frame.intersection(place.area)
            return (item.element, CGPoint(x: visible.midX, y: visible.midY))
        case .point(let x, let y):
            let point = try place.free(x: x, y: y)
            return (place.element(at: point), point)
        }
    }

    /// Works in the background and without a pointer. `nil` when the area has no bars to move.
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
        if changing.isEmpty { throw EngineError.refused(.other) }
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
}
