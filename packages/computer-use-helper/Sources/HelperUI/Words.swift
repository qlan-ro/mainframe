import Foundation

/// Text from an agent or an app, safe to show inside a sentence of ours.
extension String {
    /// One line without anything that hides or reorders text, cut to `limit` characters.
    func plain(_ limit: Int) -> String {
        let hidden: [Unicode.GeneralCategory] = [
            .control, .format, .lineSeparator, .paragraphSeparator, .privateUse, .surrogate, .unassigned,
        ]
        let spaced = unicodeScalars.map { scalar -> Character in
            hidden.contains(scalar.properties.generalCategory) ? " " : Character(scalar)
        }
        let words = String(spaced).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return words.count > limit ? words.prefix(limit - 1).trimmingCharacters(in: .whitespaces) + "…" : words
    }

    /// As a quote that text can't close by itself.
    func quoted(_ limit: Int) -> String {
        "“" + plain(limit).replacing(/[“”"„«»]/, with: "'") + "”"
    }
}
