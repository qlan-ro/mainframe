import Foundation

/// The selection to restore after the text behind it was rebuilt, or nil when it cannot be
/// carried over. A selection survives only when the characters it covered are unchanged and
/// still in range: a block that grows at its end keeps the reader's selection, while one
/// whose selected text was rewritten loses it rather than landing on the wrong words.
func preservedSelection(_ range: NSRange, oldText: NSString, newText: NSString) -> NSRange? {
  guard range.location != NSNotFound, range.length > 0 else { return nil }
  guard NSMaxRange(range) <= oldText.length, NSMaxRange(range) <= newText.length else { return nil }
  return oldText.substring(with: range) == newText.substring(with: range) ? range : nil
}
