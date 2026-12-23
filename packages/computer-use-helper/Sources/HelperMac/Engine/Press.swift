import ApplicationServices
import HelperCore

struct Press {
    let place: Place
    let work: Work

    func run(_ target: Target) throws -> Bool {
        guard case .element(let id) = target else { throw EngineError.refused(.notAllowed) }
        let item = try place.item(id)
        try place.checkOwn(item.element)
        if item.element.actions.contains(kAXPressAction) { return try press(item) }
        guard item.element.isSettable(kAXFocusedAttribute) else { throw EngineError.refused(.notAllowed) }
        return try KeyFocus(place: place, work: work).move(to: item.element)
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
        return try evidence.isThere(work, isSave: command?.isSave ?? false)
    }

    private func approve(_ item: Item) throws {
        let subject = Subject(label: item.label.cut, window: place.title)
        try work.approve(subject, isRisky: Risk.isRisky(item.label))
    }
}
