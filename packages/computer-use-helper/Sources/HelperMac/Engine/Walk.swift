/// The elements of a window that are still to be read, depth first, so the list follows the window.
struct Walk {
    /// One element, and the text of the listed one around it.
    struct Step {
        let element: Element
        let around: String
        let isInPage: Bool
    }

    private var steps: [Step]
    private var seen: Set<Element> = []

    init(from window: Element) {
        steps = [Step(element: window, around: "", isInPage: false)]
    }

    mutating func add(_ children: [Element], around: String, isInPage: Bool) {
        steps += children.reversed().map { Step(element: $0, around: around, isInPage: isInPage) }
    }

    /// Some apps list an element twice, but an ID may appear only once in a look.
    mutating func next() -> Step? {
        while let step = steps.popLast() {
            if seen.insert(step.element).inserted { return step }
        }
        return nil
    }
}
