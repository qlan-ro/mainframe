import Foundation
import Testing

@testable import HelperCore
@testable import HelperMac

struct WindowInputTests {
    @Test func aMenuCannotBorrowKeyboardFocus() {
        var presses = 0
        func attempt(_ front: pid_t?) -> Bool {
            FrontSwitch.menu(front: front, target: 9) {
                presses += 1
                return true
            }
        }
        #expect(!attempt(7))
        #expect(!attempt(nil))
        #expect(presses == 0)
        #expect(attempt(9))
        #expect(presses == 1)
    }

    @Test func aLateSaveButtonAndTheRemainingRowsAreReachable() {
        let element = Element.app(getpid())
        func item(_ role: String, _ label: String) -> Item {
            Item(element: element, axRole: "", role: role, label: label, value: nil,
                 frame: .zero, isEnabled: true, isSecure: false)
        }
        let rows = (0..<320).map { item("row", "r\($0)") }
        let fields = (0..<300).map { item("textField", "f\($0)") }
        let items = rows + fields + [item("button", "Save")]
        let first = ElementReader.fit(items)
        let second = ElementReader.fit(items, offset: first.count)
        let last = ElementReader.fit(items, offset: first.count + second.count)
        #expect(first.count == 300 && first.allSatisfy { $0.role == "textField" })
        #expect(second.first?.label == "Save")
        #expect(last.count == 21)
        #expect(Set((first + second + last).map(\.label)).count == items.count)
    }
}
