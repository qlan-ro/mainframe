import Testing

@testable import HelperCore

struct KeyRiskTests {
    private let delete = KeyTarget(.pressed, label: "Delete account", element: "e4")
    private let save = KeyTarget(.pressed, label: "Save", element: "e1")

    private func asks(_ situation: KeySituation, _ key: String, _ modifiers: Set<Modifier> = []) -> String? {
        let effect = situation.effect(of: key, modifiers)
        return effect.isRisky ? effect.label : nil
    }

    @Test func returnThatOnlyAddsALineOrSearchesDoesNotAsk() {
        for focus in [KeyTarget(.editor), KeyTarget(.search), KeyTarget(.search, isInPage: true), KeyTarget(.address)] {
            #expect(asks(KeySituation(focus: focus, hasPage: true), "return") == nil, "\(focus)")
        }
        #expect(asks(KeySituation(focus: KeyTarget(.editor)), "return", [.shift]) == nil)
        #expect(asks(KeySituation(focus: KeyTarget(.editor)), "return", [.control]) != nil)
    }

    @Test func returnThatMaySendAsks() {
        let message = KeyTarget(.field, label: "Message", element: "e9", isInPage: true)
        #expect(KeySituation(focus: message).effect(of: "return", []) == KeyEffect(label: "Return in Message", element: "e9", isRisky: true))
        // A terminal's keys for the same thing, and modifiers a page may ignore.
        for (key, modifiers) in [("m", [.control]), ("j", [.control]), ("return", [.shift]), ("return", [.option])] as [(String, Set<Modifier>)] {
            #expect(asks(KeySituation(focus: message), key, modifiers) == "Return in Message", "\(key) \(modifiers)")
        }
        #expect(asks(KeySituation(focus: KeyTarget(.field, label: "To")), "return") == "Return in To")
        #expect(asks(KeySituation(focus: KeyTarget(.choice, isInPage: true)), "return") == "Return")
        #expect(asks(KeySituation(hasPage: true), "return") == "Return")
        #expect(asks(KeySituation(focus: KeyTarget(.unknown, label: "an open menu")), "return") == "Return in an open menu")
    }

    @Test func returnPressesTheDefaultButtonWhateverHasTheFocus() {
        for focus in [nil, save, KeyTarget(.field), KeyTarget(.search), KeyTarget(.other)] {
            #expect(asks(KeySituation(focus: focus, defaultButton: delete), "return", [.shift]) == "Delete account")
        }
        #expect(asks(KeySituation(focus: KeyTarget(.field), defaultButton: save), "return") == nil)
        #expect(asks(KeySituation(focus: delete, defaultButton: save), "return") == "Delete account")
        #expect(asks(KeySituation(focus: KeyTarget(.other)), "return") == nil)
    }

    @Test func spaceIsJudgedByWhatItPresses() {
        #expect(asks(KeySituation(focus: delete), "space", [.shift]) == "Delete account")
        #expect(asks(KeySituation(focus: KeyTarget(.choice, label: "Delete my files")), "space") == "Delete my files")
        #expect(asks(KeySituation(focus: KeyTarget(.field, label: "Send to")), "space") == nil)
        #expect(asks(KeySituation(focus: save), "space") == nil)
    }

    @Test func deleteAsksOutsideAText() {
        #expect(asks(KeySituation(focus: KeyTarget(.other, label: "Inbox")), "delete") == "Delete in Inbox")
        #expect(asks(KeySituation(), "forwardDelete", [.shift]) == "Delete")
        #expect(asks(KeySituation(), "h", [.control]) == "Delete")
        #expect(asks(KeySituation(focus: KeyTarget(.field)), "delete") == nil)
        #expect(asks(KeySituation(focus: KeyTarget(.field)), "d", [.control]) == nil)
    }

    @Test func aShortcutIsJudgedByItsCommand() {
        #expect(asks(KeySituation(command: KeyTarget(.pressed, label: "Send Message")), "d", [.command, .shift]) == "Send Message")
        #expect(asks(KeySituation(command: KeyTarget(.pressed, label: "Bold")), "b", [.command]) == nil)
        #expect(asks(KeySituation(focus: KeyTarget(.editor)), "return", [.command]) == "Command-Return")
        #expect(asks(KeySituation(), "k", [.command]) == nil)
    }

    @Test func onlyAWebAddressIsPlain() {
        for text in ["", "example.com", "https://example.com/a:b", "localhost:3000", "example.com:8080/x", "how to cook: rice"] {
            #expect(KeySituation.isPlainAddress(text), "\(text)")
        }
        for text in ["javascript:send()", " JavaScript:1/send()", "data:text/html,x", "file:///etc", "mailto:a@example.com"] {
            #expect(!KeySituation.isPlainAddress(text), "\(text)")
        }
    }
}
