import ApplicationServices
import HelperCore

struct Press {
    let place: Place
    let work: Work

    func run(_ target: Target) throws -> Bool {
        switch target {
        case .element(let id):
            let item = try place.item(id)
            try place.checkOwn(item.element)
            if item.element.actions.contains(kAXPressAction) { return try press(item) }
            if item.element.isSettable(kAXFocusedAttribute) { return try focus(item) }
            let middle = CGPoint(x: item.frame.midX, y: item.frame.midY)
            try place.checkFree(middle)
            return try click(middle, item)
        case .point(let x, let y):
            let point = try place.free(x: x, y: y)
            let hit = place.element(at: point)
            if let hit { try place.checkOwn(hit) }
            let pressable = hit?.enclosing(limit: 6) { $0.actions.contains(kAXPressAction) }
            if let item = pressable.flatMap(ElementReader.item) { return try press(item) }
            return try click(point, hit.flatMap(ElementReader.item))
        }
    }

    private func press(_ item: Item) throws -> Bool {
        let command = item.axRole == kAXMenuItemRole ? MenuCommand(item.element) : nil
        try command?.checkAllowed()
        try approve(item)
        let evidence = try Evidence(place, about: item.element, work: work)
        try work.willPost()
        let error = item.element.press()
        // An app that opens a dialog may answer only when that is closed, so a timeout says nothing.
        if error == .actionUnsupported || error == .invalidUIElement { throw EngineError.refused(.elementGone) }
        return try command?.isSave == true ? evidence.isSaved(work) : evidence.isThere(work)
    }

    private func focus(_ item: Item) throws -> Bool {
        try work.willPost()
        item.element.set(kAXFocusedAttribute, kCFBooleanTrue)
        for _ in 0..<20 {
            if item.element.bool(kAXFocusedAttribute) == true { return true }
            try work.pause(0.02)
        }
        return false
    }

    private func click(_ point: CGPoint, _ item: Item?) throws -> Bool {
        guard let window = place.windows.last(where: { $0.frame.contains(point) }) else {
            throw EngineError.refused(.outsideWindow)
        }
        if let item { try approve(item) }
        let evidence = try Evidence(place, about: item?.element, work: work)
        try place.checkFree(point)
        try AppInput(place.pid).click(at: point, in: window.id, work)
        return try evidence.isThere(work)
    }

    private func approve(_ item: Item) throws {
        let subject = Subject(label: item.label.cut, window: place.title)
        try work.approve(subject, isRisky: Risk.isRisky(item.label))
    }
}
