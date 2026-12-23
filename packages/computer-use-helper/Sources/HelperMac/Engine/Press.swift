import ApplicationServices
import HelperCore

struct Press {
    let place: Place
    let work: Work

    func run(_ target: Target) throws -> Bool {
        guard case .element(let id) = target else { throw EngineError.refused(.notAllowed) }
        let item = try place.item(id)
        try place.checkOwn(item.element)
        if item.element.actions.contains(kAXPressAction) { return try press(item, id) }
        guard item.element.isSettable(kAXFocusedAttribute) else { throw EngineError.refused(.notAllowed) }
        guard ElementReader.pressed.contains(item.role) else {
            return try KeyFocus(place: place, work: work).move(to: item.element)
        }
        return try pressByKey(item, id)
    }

    /// Chrome doesn't offer to press what is on a page, and answers with success when asked anyway.
    private func pressByKey(_ item: Item, _ id: String) throws -> Bool {
        try approve(item, id)
        let focus = KeyFocus(place: place, work: work)
        guard try focus.move(to: item.element) else { return false }
        let evidence = try Evidence(place, about: item.element, isPress: true, work: work)
        guard focus.isOn(item.element) else { throw EngineError.refused(.elementGone) }
        try place.checkUnchanged(item)
        let (space, enter) = (49, 36)
        let code = ["link", "menuItem"].contains(item.role) ? enter : space
        try AppInput(place).press(Stroke(code: CGKeyCode(code), modifiers: []), work)
        return try evidence.isThere(work)
    }

    private func press(_ item: Item, _ id: String) throws -> Bool {
        let command = item.axRole == kAXMenuItemRole ? MenuCommand(item.element) : nil
        try command?.checkAllowed()
        try approve(item, id)
        // For a text field, getting the focus is the effect.
        let isPress = ElementReader.pressed.contains(item.role)
        let evidence = try Evidence(place, about: item.element, isPress: isPress, work: work)
        try place.checkUnchanged(item)
        try place.memory.willPost(work, isPress: true)
        let error = item.element.press()
        // An app that opens a dialog may answer only when that is closed, so a timeout says nothing.
        if error == .actionUnsupported || error == .invalidUIElement { throw EngineError.refused(.elementGone) }
        return try evidence.isThere(work, isSave: command?.isSave ?? false)
    }

    private func approve(_ item: Item, _ id: String) throws {
        let subject = Subject(label: item.label.cut, window: place.title, element: id)
        try work.approve(subject, isRisky: Risk.isRisky(item.label))
    }
}
