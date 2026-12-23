import Foundation

/// What an action is about to press, in the app's own words.
public struct Subject: Hashable, Sendable {
    public let label: String
    public let window: String

    public init(label: String, window: String) {
        self.label = label
        self.window = window
    }
}

/// Whether pressing something may send, delete, buy or publish, so the person is asked about it on
/// its own. It reads the label, so it can't catch a button without one or in a language not here.
public enum Risk {
    private static let words: Set<String> = [
        // English
        "buy", "checkout", "delete", "deactivate", "discard", "donate", "erase", "format", "order", "pay",
        "post", "publish", "purchase", "remove", "reply", "reset", "revoke", "send", "share", "sell",
        "submit", "subscribe", "transfer", "trash", "uninstall", "wipe", "withdraw",
        // German
        "absenden", "bestellen", "bezahlen", "entfernen", "kaufen", "löschen", "senden", "überweisen",
        "veröffentlichen", "zurücksetzen",
        // French
        "acheter", "commander", "effacer", "envoyer", "payer", "publier", "réinitialiser", "supprimer",
        // Spanish and Portuguese
        "borrar", "comprar", "eliminar", "enviar", "excluir", "pagar", "publicar",
        // Italian
        "acquista", "cancella", "elimina", "invia", "paga", "pubblica",
        // Romanian
        "cumpără", "plătește", "publică", "șterge", "trimite",
    ]

    public static func isRisky(_ label: String) -> Bool {
        let parts = label.lowercased().components(separatedBy: CharacterSet.letters.inverted)
        return parts.contains { words.contains($0) }
    }

    /// Shortcuts that commonly send or delete, for when no menu item names what they do.
    public static func isRisky(key: String, _ modifiers: Set<Modifier>) -> Bool {
        modifiers.contains(.command) && ["return", "delete", "forwardDelete"].contains(key)
    }
}
