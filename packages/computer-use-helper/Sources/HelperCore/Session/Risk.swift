import Foundation

/// What an action is about to press, in the app's own words.
public struct Subject: Hashable, Sendable {
    public let label: String
    public let window: String
    /// The ID it has in the looks at this app, so a yes to one button is none to its twin.
    public let element: String

    public init(label: String, window: String, element: String = "") {
        self.label = label
        self.window = window
        self.element = element
    }

    var words: Subject { Subject(label: label, window: window) }
}

/// Whether pressing something may send, delete, buy or publish, so the person is asked about it on
/// its own. It reads the label, so it can't catch a button without one or in a language not here.
public enum Risk {
    private static let words: Set<String> = [
        // English
        "allow", "approve", "archive", "authorise", "authorize", "bid", "bin", "buy", "checkout", "confirm",
        "delete", "deactivate", "discard", "donate", "empty", "erase", "format", "install", "merge", "order",
        "pay", "post", "publish", "purchase", "remove", "reply", "reset", "revoke", "run", "send", "share",
        "sell", "submit", "subscribe", "transfer", "trash", "uninstall", "unsubscribe", "wipe", "withdraw",
        // German
        "absenden", "bestätigen", "bestellen", "bezahlen", "entfernen", "genehmigen", "installieren", "kaufen",
        "löschen", "papierkorb", "senden", "überweisen", "veröffentlichen", "zurücksetzen",
        // French
        "acheter", "approuver", "commander", "confirmer", "corbeille", "effacer", "envoyer", "installer", "payer",
        "publier", "réinitialiser", "supprimer",
        // Spanish and Portuguese
        "aprobar", "aprovar", "borrar", "comprar", "confirmar", "eliminar", "enviar", "excluir", "instalar",
        "lixeira", "pagar", "papelera", "publicar",
        // Italian
        "acquista", "approva", "cancella", "cestino", "conferma", "elimina", "installa", "invia", "paga", "pubblica",
        // Romanian
        "aprobă", "confirmă", "cumpără", "instalează", "plătește", "publică", "șterge", "trimite",
    ]
    private static let phrases = [["clear", "all"]]
    /// "Sign" puts a name under something, but these only let somebody in or out.
    private static let afterSign: Set<String> = ["in", "on", "out", "up"]

    public static func isRisky(_ label: String) -> Bool {
        let parts = label.lowercased().components(separatedBy: CharacterSet.letters.inverted).filter { !$0.isEmpty }
        let pairs = zip(parts, parts.dropFirst() + [""])
        return pairs.contains { word, next in
            words.contains(word) || phrases.contains([word, next]) || word == "sign" && !afterSign.contains(next)
        }
    }

    /// Shortcuts that commonly send or delete, for when no menu item names what they do.
    public static func isRisky(key: String, _ modifiers: Set<Modifier>) -> Bool {
        modifiers.contains(.command) && ["return", "delete", "forwardDelete"].contains(key)
    }
}
