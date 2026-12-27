import Testing

@testable import HelperMac

struct WalkTests {
    @Test func anElementTheAppListsTwiceIsReadOnce() {
        let (window, list, row, button) = (Element.app(1), Element.app(2), Element.app(3), Element.app(4))
        let children = [window: [list, button, list], list: [row, row], row: [window]]
        var walk = Walk(from: window)
        var read: [Element] = []
        while read.count < 20, let step = walk.next() {
            read.append(step.element)
            walk.add(children[step.element] ?? [], around: "", isInPage: false)
        }
        #expect(read == [window, list, row, button])
    }
}
