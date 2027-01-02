import Foundation
import Testing

@testable import HelperCore
@testable import HelperMac

struct WindowInputTests {
    @Test func redoAcceptsEitherCaseWithExplicitShift() {
        #expect(MenuCommand.isEditing("Z", [.command, .shift]))
        #expect(MenuCommand.isEditing("z", [.command, .shift]))
        #expect(!MenuCommand.isEditing("Z", [.command, .shift, .option]))
        #expect(!MenuCommand.isEditing("A", [.command, .shift]))
    }

    @Test func aMenuCannotBorrowKeyboardFocus() {
        var presses = 0
        func attempt(_ initial: pid_t?, then after: pid_t? = 9) -> Bool {
            var front = initial
            return FrontSwitch.menu(front: { front }, target: 9) {
                front = after
                return true
            } press: { _ in
                presses += 1
                return true
            }
        }
        #expect(!attempt(7))
        #expect(!attempt(nil))
        #expect(!attempt(9, then: 7))
        #expect(!attempt(9, then: nil))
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
        var reading = ElementReader.Reading(items: items)
        let first = reading.page(at: 0)
        let second = reading.page(at: 300)
        let last = reading.page(at: 600)
        #expect(first.truncated && first.items.count == 300 && first.items.allSatisfy { $0.role == "textField" })
        #expect(second.truncated && second.items.first?.label == "Save")
        #expect(!last.truncated && last.items.count == 21)
        #expect(Set((first.items + second.items + last.items).map(\.label)).count == items.count)
        #expect(!reading.page(at: 321).truncated)
        let pastEnd = reading.page(at: .max)
        #expect(pastEnd.items.isEmpty && !pastEnd.truncated)
        reading.isTruncated = true
        #expect(reading.page(at: 600).truncated)
    }
}
