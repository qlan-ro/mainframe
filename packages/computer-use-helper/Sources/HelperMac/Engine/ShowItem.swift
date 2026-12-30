import ApplicationServices
import HelperCore

/// Scrolls by asking the app to show an item that is out of sight, about as far away as wanted.
struct ShowItem {
    let place: Place
    let work: Work

    private struct Found {
        let element: Element
        let frame: CGRect
        let level: Int
    }

    private static let show = "AXScrollToVisible"
    private static let mostRead = 1_500

    /// Looks around `element` for the nearest container with something out of sight in that direction.
    func run(around element: Element, dx: CGFloat, dy: CGFloat) throws -> Bool {
        let way = Way(dx: dx, dy: dy)
        var container: Element? = element
        for _ in 0..<30 {
            guard let current = container, current != place.window else { break }
            if let frame = current.frame {
                let items = try framed(in: current)
                let visible = frame.intersection(place.area)
                var order = Self.nearest(items.map(\.frame), to: visible, way)
                if order.isEmpty { order = Self.clipped(items.map { ($0.frame, $0.level) }, by: visible, way).map { [$0] } ?? [] }
                let item = order.prefix(8).map { items[$0] }.first { $0.element.actions.contains(Self.show) }
                if let item { return try show(item) }
            }
            container = current.element(kAXParentAttribute)
        }
        throw EngineError.refused(.nothingChanged)
    }

    private func show(_ item: Found) throws -> Bool {
        try place.memory.willPost(work)
        AXUIElementPerformAction(item.element.ref, Self.show as CFString)
        for _ in 0..<40 {
            if let now = item.element.frame, !now.isNear(item.frame) { return true }
            try work.pause(0.02)
        }
        return false
    }

    private func framed(in container: Element) throws -> [Found] {
        var found: [Found] = []
        var elements = container.children
        for level in 0..<3 where found.count < Self.mostRead {
            var next: [Element] = []
            for element in elements.prefix(Self.mostRead) {
                try work.checkpoint()
                let values = element.read([kAXPositionAttribute, kAXSizeAttribute, kAXChildrenAttribute])
                if let frame = Element.frame(position: values[0], size: values[1]), !frame.isEmpty {
                    found.append(Found(element: element, frame: frame, level: level))
                }
                next += (values[2] as? [AXUIElement] ?? []).map(Element.init)
            }
            elements = next
        }
        return found
    }

    /// The direction to scroll in and how far.
    struct Way {
        let isVertical: Bool
        let distance: CGFloat

        init(dx: CGFloat, dy: CGFloat) {
            isVertical = dy != 0
            distance = isVertical ? dy : dx
        }

        func ends(of frame: CGRect) -> (start: CGFloat, end: CGFloat) {
            isVertical ? (frame.minY, frame.maxY) : (frame.minX, frame.maxX)
        }
    }

    /// The frames out of sight in the wanted direction, those nearest to the wanted distance first.
    static func nearest(_ frames: [CGRect], to visible: CGRect, _ way: Way) -> [Int] {
        let (low, high) = way.ends(of: visible)
        let away = frames.enumerated().compactMap { index, frame -> (Int, CGFloat)? in
            let (start, end) = way.ends(of: frame)
            // How far the content has to move to show all of it.
            let needed = way.distance > 0 ? end - high : low - start
            return needed > 1 ? (index, needed) : nil
        }
        let wanted = abs(way.distance)
        return away.sorted { abs($0.1 - wanted) < abs($1.1 - wanted) }.map(\.0)
    }

    /// Chromium cuts what is out of sight down to a line at the edge, all in the same place. So the
    /// distance is counted in items, as far apart as those in sight.
    static func clipped(_ items: [(frame: CGRect, level: Int)], by visible: CGRect, _ way: Way) -> Int? {
        let (low, high) = way.ends(of: visible)
        func isCut(_ frame: CGRect) -> Bool {
            let (start, end) = way.ends(of: frame)
            return end - start <= 1.5 && (way.distance > 0 ? high - start <= 2 : end - low <= 2)
        }
        for level in 0..<3 {
            let own = items.indices.filter { items[$0].level == level }
            let cut = own.filter { isCut(items[$0].frame) }
            guard !cut.isEmpty else { continue }
            let starts = own.map { way.ends(of: items[$0].frame) }.filter { $0.end - $0.start > 1.5 }.map(\.start).sorted()
            let gaps = zip(starts.dropFirst(), starts).map { $0 - $1 }.filter { $0 > 1 }.sorted()
            let apart = gaps.isEmpty ? visible.height : gaps[gaps.count / 2]
            let steps = min(cut.count, max(1, Int((abs(way.distance) / apart).rounded()))) - 1
            // The nearest of those above is the last one.
            return way.distance > 0 ? cut[steps] : cut[cut.count - 1 - steps]
        }
        return nil
    }
}
