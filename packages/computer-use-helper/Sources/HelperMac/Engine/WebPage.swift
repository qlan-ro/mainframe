import ApplicationServices
import HelperCore

/// Apps built on a browser engine describe their page only once somebody asks, and a moment later.
enum WebPage {
    /// Electron's own switch. Other apps answer that they don't know it.
    @discardableResult static func request(from app: Element) -> Bool {
        app.set("AXManualAccessibility", kCFBooleanTrue)
    }

    /// Returns at once for a window without a page, or with one that is there already.
    static func wait(in place: Place, _ work: Work) throws {
        let isElectron = request(from: place.app)
        let end = DispatchTime.now() + 2.5
        while DispatchTime.now() < end {
            let page = try find(in: place.window, work)
            if let page, page.children.contains(where: { $0.role != kAXScrollBarRole }) { return }
            if page == nil, !isElectron { return }
            try work.pause(0.05)
        }
    }

    private static func find(in window: Element, _ work: Work) throws -> Element? {
        var level = [window]
        for _ in 0..<12 {
            try work.checkpoint()
            if let page = level.first(where: { $0.role == "AXWebArea" }) { return page }
            level = Array(level.flatMap(\.children).prefix(200))
        }
        return nil
    }
}
