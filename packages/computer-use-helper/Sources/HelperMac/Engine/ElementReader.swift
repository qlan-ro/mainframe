import ApplicationServices
import HelperCore

/// One element of a look, with what has to be unchanged when it is used.
struct Item: Sendable {
    let element: Element
    let axRole: String
    let role: String
    let label: String
    let value: String?
    let frame: CGRect
    let isEnabled: Bool
    let isSecure: Bool
}

/// Lists what is in a window, without the value of any secure field.
enum ElementReader {
    private static let attributes = [
        kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute,
        kAXPositionAttribute, kAXSizeAttribute, kAXEnabledAttribute, kAXChildrenAttribute,
        kAXPlaceholderValueAttribute, kAXHelpAttribute, kAXTitleUIElementAttribute,
    ]

    private static let roles = [
        "AXButton": "button", "AXCell": "cell", "AXCheckBox": "checkBox", "AXComboBox": "comboBox",
        "AXDateField": "dateField", "AXDisclosureTriangle": "disclosureTriangle", "AXHeading": "heading",
        "AXImage": "image", "AXIncrementor": "stepper", "AXLink": "link", "AXMenuButton": "menuButton",
        "AXMenuItem": "menuItem", "AXPopUpButton": "popUpButton", "AXRadioButton": "radioButton", "AXRow": "row",
        "AXScrollArea": "scrollArea", "AXSearchField": "searchField", "AXSlider": "slider",
        "AXStaticText": "staticText", "AXTextArea": "textArea", "AXTextField": "textField",
    ]
    private static let windowButtons = [
        kAXCloseButtonSubrole: "Close window", kAXMinimizeButtonSubrole: "Minimize window",
        kAXZoomButtonSubrole: "Zoom window", kAXFullScreenButtonSubrole: "Full screen",
    ]
    /// Dropped first when there are too many.
    private static let passive: Set<String> = ["cell", "heading", "image", "row", "scrollArea", "staticText"]
    private static let pressed: Set<String> = [
        "button", "checkBox", "link", "menuButton", "menuItem", "popUpButton", "radioButton", "tab",
    ]
    private static let mostVisited = 6_000

    static func items(in place: Place, work: Work) throws -> (items: [Item], isTruncated: Bool) {
        var found: [Item] = []
        // Depth first, so the list follows the window.
        var next = [place.window]
        var visited = 0
        let end = DispatchTime.now() + 5
        while let element = next.popLast() {
            try work.checkpoint()
            visited += 1
            if visited > mostVisited || DispatchTime.now() > end { return (fit(found), true) }
            let values = element.read(attributes)
            let frame = Element.frame(position: values[5], size: values[6])
            let isOutside = frame.map { !$0.isEmpty && !$0.intersects(place.area) } ?? false
            if isOutside || values[0] as? String == kAXSheetRole && FilePanel.owns(element) { continue }
            let item = item(element, values, frame)
            if let item, isWorthListing(item) { found.append(item) }
            if item?.isSecure != true, let children = values[8] as? [AXUIElement] {
                next += children.reversed().map(Element.init)
            }
        }
        return (fit(found), found.count > Limits.elements)
    }

    /// Reads `element` again, to compare it with the look or to name what a point hits.
    static func item(_ element: Element) -> Item? {
        let values = element.read(attributes)
        return item(element, values, Element.frame(position: values[5], size: values[6]))
    }

    private static func item(_ element: Element, _ values: [Any?], _ frame: CGRect?) -> Item? {
        guard let axRole = values[0] as? String, let frame, !frame.isEmpty else { return nil }
        let subrole = values[1] as? String
        let isSecure = subrole == kAXSecureTextFieldSubrole
        let role = isSecure ? "secureTextField" : subrole == "AXTabButton" ? "tab" : roles[axRole] ?? "group"
        let texts = [windowButtons[subrole ?? ""], values[2], values[3], Element.element(values[11])?.read(kAXValueAttribute).value, values[9], values[10]]
        var label = texts.lazy.compactMap { $0 as? String }.first { !$0.isEmpty } ?? ""
        if label.isEmpty, pressed.contains(role) { label = innerText(values[8]) }
        return Item(
            element: element, axRole: axRole, role: role, label: label, value: isSecure ? nil : text(values[4]),
            frame: frame, isEnabled: values[7] as? Bool ?? true, isSecure: isSecure)
    }

    /// Web pages often put a button's words into elements inside it.
    private static func innerText(_ children: Any?, depth: Int = 3) -> String {
        guard depth > 0 else { return "" }
        for child in (children as? [AXUIElement] ?? []).prefix(8).map(Element.init) {
            let values = child.read([kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXChildrenAttribute])
            let own = values.prefix(3).lazy.compactMap { $0 as? String }.first { !$0.isEmpty }
            let text = own ?? innerText(values[3], depth: depth - 1)
            if !text.isEmpty { return text }
        }
        return ""
    }

    private static func text(_ value: Any?) -> String? {
        switch value {
        case let text as String: text.isEmpty ? nil : text
        case let number as NSNumber: number.stringValue
        default: nil
        }
    }

    /// Something to operate, other than the buttons every window has.
    static func isControl(_ item: Item) -> Bool {
        !passive.contains(item.role) && item.role != "group" && !windowButtons.values.contains(item.label)
    }

    private static func isWorthListing(_ item: Item) -> Bool {
        passive.contains(item.role) || item.role == "group" ? !(item.label + (item.value ?? "")).isEmpty : true
    }

    static func fit(_ items: [Item]) -> [Item] {
        guard items.count > Limits.elements else { return items }
        let active = items.filter { !passive.contains($0.role) && $0.role != "group" }.prefix(Limits.elements)
        var room = Limits.elements - active.count
        var kept: [Item] = []
        var isLeft = active.count
        for item in items {
            if passive.contains(item.role) || item.role == "group" {
                guard room > 0 else { continue }
                room -= 1
            } else {
                guard isLeft > 0 else { continue }
                isLeft -= 1
            }
            kept.append(item)
        }
        return kept
    }
}

extension Item {
    /// In pixels of the image, and only the part that is in it.
    func shown(as id: String, in place: Place) -> Seen.Element {
        let visible = frame.intersection(place.area).offsetBy(dx: -place.area.minX, dy: -place.area.minY)
        let edges = [visible.minX, visible.minY, visible.maxX, visible.maxY].map { Int(($0 * place.scale).rounded()) }
        return Seen.Element(
            id: id, role: role, label: label.cut, value: value?.cut,
            frame: [edges[0], edges[1], edges[2] - edges[0], edges[3] - edges[1]], enabled: isEnabled)
    }
}

extension String {
    var cut: String {
        String(String.UnicodeScalarView(unicodeScalars.prefix(Limits.elementTextCharacters)))
    }
}
