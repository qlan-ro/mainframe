import ApplicationServices
import Foundation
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
    var isFocused = false
    var isSelected = false
}

/// Lists what is in a window, without the value of any secure field.
enum ElementReader {
    private static let attributes = [
        kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute,
        kAXPositionAttribute, kAXSizeAttribute, kAXEnabledAttribute, kAXChildrenAttribute,
        kAXPlaceholderValueAttribute, kAXHelpAttribute, kAXTitleUIElementAttribute, kAXFocusedAttribute,
        kAXSelectedAttribute,
    ]

    static let pageRole = "page"
    private static let roles = [
        "AXButton": "button", "AXCell": "cell", "AXCheckBox": "checkBox", "AXComboBox": "comboBox",
        "AXDateField": "dateField", "AXDisclosureTriangle": "disclosureTriangle", "AXHeading": "heading",
        "AXImage": "image", "AXIncrementor": "stepper", "AXLink": "link", "AXMenuButton": "menuButton",
        "AXMenuItem": "menuItem", "AXPopUpButton": "popUpButton", "AXRadioButton": "radioButton", "AXRow": "row",
        "AXScrollArea": "scrollArea", "AXSearchField": "searchField", "AXSlider": "slider",
        "AXStaticText": "staticText", "AXTextArea": "textArea", "AXTextField": "textField",
        "AXWebArea": pageRole,
    ]
    private static let windowButtons = [
        kAXCloseButtonSubrole: "Close window", kAXMinimizeButtonSubrole: "Minimize window",
        kAXZoomButtonSubrole: "Zoom window", kAXFullScreenButtonSubrole: "Full screen",
    ]
    /// Dropped first when there are too many.
    private static let passive: Set<String> = ["cell", "heading", "image", "page", "row", "scrollArea", "staticText"]
    static let pressed: Set<String> = [
        "button", "checkBox", "link", "menuButton", "menuItem", "popUpButton", "radioButton", "tab",
    ]
    private static let mostVisited = 6_000

    /// Neither shown nor operated, and neither is what is in them.
    private static let skipped: Set<String> = [
        kAXScrollBarRole, kAXValueIndicatorRole, kAXSplitterRole, kAXRulerRole, kAXRulerMarkerRole, kAXGrowAreaRole,
    ]
    private static let page = "AXWebArea"

    /// What one pass over a window found.
    struct Reading {
        var items: [Item] = []
        var content = Content()
        var isTruncated = false
        var page: Element?
        var hasPage: Bool { page != nil }
        /// A page is there and hasn't described itself yet, or not all of it.
        var isLoading = false
        /// Large parts of the window that don't say what they show, such as a canvas.
        var blind: [CGRect] = []
        /// A box is there that doesn't say whether it is ticked.
        var hasUntoldState = false

        /// Whether somebody who only reads the list misses something. An empty layer over a page hides nothing.
        var needsImage: Bool {
            let isBlind = blind.contains { spot in
                !items.contains { $0.role != ElementReader.pageRole && spot.contains(CGPoint(x: $0.frame.midX, y: $0.frame.midY)) }
            }
            return isBlind || !items.contains(where: ElementReader.isControl)
        }
    }

    /// One element that is still to be read, and the text of the listed one around it.
    private struct Next {
        let element: Element
        let around: String
        let isInPage: Bool
    }

    static func read(_ place: Place, work: Work) throws -> Reading {
        var reading = Reading()
        // Depth first, so the list follows the window.
        var next = [Next(element: place.window, around: "", isInPage: false)]
        var visited = 0
        let end = DispatchTime.now() + 5
        while let current = next.popLast() {
            let (element, around) = (current.element, current.around)
            try work.checkpoint()
            visited += 1
            reading.isTruncated = visited > mostVisited || DispatchTime.now() > end
            if reading.isTruncated { break }
            let values = element.read(attributes)
            let axRole = values[0] as? String ?? ""
            let frame = Element.frame(position: values[5], size: values[6])
            let isOutside = frame.map { !$0.isEmpty && !$0.intersects(place.area) } ?? false
            if isOutside || skipped.contains(axRole) || axRole == kAXSheetRole && FilePanel.owns(element) { continue }
            let item = item(element, values, frame)
            if ["checkBox", "radioButton"].contains(item?.role), values[4] as? String == "" { reading.hasUntoldState = true }
            var inner = around
            if let item, isWorthListing(item, in: place, around: around) {
                reading.items.append(item)
                reading.content.add(item, isInPage: current.isInPage)
                inner = item.label.isEmpty ? around : item.label
            }
            guard item?.isSecure != true else { continue }
            let children = children(of: element, axRole, values[8])
            let isInPage = current.isInPage || axRole == page
            if axRole == page { note(element, isEmpty: children.isEmpty, in: &reading) }
            if children.isEmpty, let item, isBlind(item, in: place) { reading.blind.append(item.frame) }
            next += children.reversed().map { Next(element: $0, around: inner, isInPage: isInPage) }
        }
        reading.isTruncated = reading.isTruncated || reading.items.count > Limits.elements
        reading.items = fit(withoutEchoes(reading.items))
        return reading
    }

    /// Of a long table only the rows in sight, instead of asking each of the others where it is.
    private static func children(of element: Element, _ axRole: String, _ children: Any?) -> [Element] {
        if [kAXTableRole, kAXOutlineRole].contains(axRole) {
            let values = element.read([kAXVisibleRowsAttribute, kAXHeaderAttribute])
            if let rows = values[0] as? [AXUIElement], !rows.isEmpty {
                return [Element.element(values[1])].compactMap(\.self) + rows.map(Element.init)
            }
        }
        return (children as? [AXUIElement] ?? []).map(Element.init)
    }

    private static func note(_ page: Element, isEmpty: Bool, in reading: inout Reading) {
        reading.page = page
        if isEmpty || page.bool("AXLoaded") == false { reading.isLoading = true }
    }

    private static func isBlind(_ item: Item, in place: Place) -> Bool {
        let shown = item.frame.intersection(place.area)
        let isQuiet = !isControl(item) && item.label.isEmpty && (item.value ?? "").isEmpty
        return isQuiet && shown.width * shown.height > 0.25 * place.area.width * place.area.height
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
        // A heading's number is only its level.
        let hidesValue = isSecure || role == "heading" && !label.isEmpty
        return Item(
            element: element, axRole: axRole, role: role, label: label, value: hidesValue ? nil : text(values[4]),
            frame: frame, isEnabled: values[7] as? Bool ?? true, isSecure: isSecure,
            isFocused: values[12] as? Bool ?? false, isSelected: values[13] as? Bool ?? false)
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

    /// Not what repeats the window's title or the words of the button around it.
    private static func isWorthListing(_ item: Item, in place: Place, around: String) -> Bool {
        guard passive.contains(item.role) || item.role == "group" else { return true }
        let text = item.label.isEmpty ? item.value ?? "" : item.label
        guard text.contains(where: { $0.isLetter || $0.isNumber || $0.isSymbol }), text != around else { return false }
        return item.role != "group" || text != place.title && !(item.label.isEmpty && Double(text) != nil)
    }

    /// A form shows a field's name beside it, and the field has it too.
    static func withoutEchoes(_ items: [Item]) -> [Item] {
        func text(_ item: Item) -> String { item.label.isEmpty ? item.value ?? "" : item.label }
        return items.indices.filter { index in
            guard items[index].role == "staticText" else { return true }
            let own = text(items[index]).trimmingCharacters(in: .whitespacesAndNewlines)
            let beside = [index - 1, index + 1].filter(items.indices.contains).map { items[$0] }
            return !own.isEmpty && !beside.contains { isControl($0) && $0.label == own }
        }.map { items[$0] }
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
    func isSame(as other: Item, orDisabled: Bool = false) -> Bool {
        axRole == other.axRole && label == other.label && isSecure == other.isSecure
            && (orDisabled || isEnabled == other.isEnabled)
    }

    /// In pixels of the image, and only the part that is in it.
    func shown(as id: String, in place: Place) -> Seen.Element {
        let visible = frame.intersection(place.area).offsetBy(dx: -place.area.minX, dy: -place.area.minY)
        let edges = [visible.minX, visible.minY, visible.maxX, visible.maxY].map { Int(($0 * place.scale).rounded()) }
        return Seen.Element(
            id: id, role: role, label: label.cut, value: value?.cut,
            frame: [edges[0], edges[1], edges[2] - edges[0], edges[3] - edges[1]], enabled: isEnabled,
            isFocused: isFocused && role != "page", isSelected: isSelected)
    }
}

extension String {
    var cut: String {
        String(String.UnicodeScalarView(unicodeScalars.prefix(Limits.elementTextCharacters)))
    }
}
