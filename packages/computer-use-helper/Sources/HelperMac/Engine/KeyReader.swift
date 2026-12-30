import ApplicationServices
import HelperCore

/// Finds out what a key would reach in the app right now.
struct KeyReader {
    let place: Place

    func situation(command: MenuCommand?, for key: String, _ modifiers: Set<Modifier>) -> KeySituation {
        var situation = KeySituation(hasPage: place.memory.hasPage)
        situation.command = command.map { KeyTarget(.pressed, label: $0.title) }
        guard situation.command == nil, KeySituation.matters(key, modifiers) else { return situation }
        if hasOpenMenu {
            situation.focus = selectedInMenu ?? KeyTarget(.unknown, label: "an open menu")
            return situation
        }
        situation.focus = place.focused.map(focus)
        situation.defaultButton = defaultButton
        return situation
    }

    private func target(_ item: Item, _ kind: KeyTarget.Kind, isInPage: Bool = false) -> KeyTarget {
        // A page's title isn't what a key in it does.
        let label = item.role == ElementReader.pageRole ? "" : item.label
        return KeyTarget(kind, label: label, element: place.memory.names.name(item), isInPage: isInPage)
    }

    private func focus(_ element: Element) -> KeyTarget {
        let surroundings = Surroundings(of: element)
        guard let item = ElementReader.item(element) else {
            return KeyTarget(.unknown, isInPage: surroundings.isInPage)
        }
        return target(item, kind(of: item, surroundings), isInPage: surroundings.isInPage)
    }

    private func kind(of item: Item, _ surroundings: Surroundings) -> KeyTarget.Kind {
        switch item.role {
        case "checkBox", "radioButton": return .choice
        case let role where ElementReader.pressed.contains(role): return .pressed
        case "searchField": return .search
        case "textArea": return !surroundings.isInPage && fillsWindow(item) ? .editor : .field
        case "textField", "secureTextField", "comboBox", "dateField":
            if surroundings.isSearch { return .search }
            let isAddress = surroundings.isInToolbar && KeySituation.isPlainAddress(item.value ?? "")
            return isAddress ? .address : .field
        default: return .other
        }
    }

    /// A field for messages is lower than that, however long its text is.
    private func fillsWindow(_ item: Item) -> Bool {
        guard let window = place.window.frame else { return false }
        let around = item.element.element(kAXParentAttribute).flatMap { $0.role == kAXScrollAreaRole ? $0.frame : nil }
        return min(item.frame.height, around?.height ?? .infinity) >= window.height / 3
    }

    private var defaultButton: KeyTarget? {
        let sheets = place.window.children.filter { $0.role == kAXSheetRole }
        let button = (sheets + [place.window]).lazy.compactMap { $0.element(kAXDefaultButtonAttribute) }.first
        return button.flatMap(ElementReader.item).map { target($0, .pressed) }
    }

    private var hasOpenMenu: Bool { place.windows.contains { $0.layer == WindowFinder.menuLayer } }

    /// Of two open menus, the one with the item that matters.
    private var selectedInMenu: KeyTarget? {
        let menus = Set(place.elements.values.filter { $0.axRole == kAXMenuItemRole }.compactMap { $0.element.element(kAXParentAttribute) })
        let selected = menus.flatMap { $0.elements(kAXSelectedChildrenAttribute) }.compactMap(ElementReader.item)
        let item = selected.first { Risk.isRisky($0.label) } ?? selected.first
        return item.map { target($0, .pressed) }
    }
}

/// What a control sits in.
private struct Surroundings {
    var isInPage = false
    var isInToolbar = false
    var isSearch = false

    init(of element: Element) {
        var next: Element? = element
        for _ in 0..<100 {
            guard let current = next else { return }
            let values = current.read([kAXRoleAttribute, kAXSubroleAttribute, kAXParentAttribute])
            let (role, subrole) = (values[0] as? String, values[1] as? String)
            if subrole == kAXSearchFieldSubrole || subrole == "AXLandmarkSearch" { isSearch = true }
            if role == kAXToolbarRole { isInToolbar = true }
            if role == "AXWebArea" { isInPage = true }
            if isInPage || role == kAXWindowRole || role == kAXSheetRole { return }
            next = Element.element(values[2])
        }
    }
}
