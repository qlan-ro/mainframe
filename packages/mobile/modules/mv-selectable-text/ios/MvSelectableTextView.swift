import ExpoModulesCore
import UIKit

/// One styled inline run of a block, produced by the JS markdown serializer.
/// Styling is pre-resolved (no markdown parsing here) so rendering is deterministic.
/// The paragraph-level fields (`indent`, `firstIndent`, `spaceAfter`) ride on every run of
/// a paragraph; a block with several paragraphs (list, quote) carries "\n" runs between them.
struct SelectableRun: Record {
  @Field var text: String = ""
  @Field var bold: Bool = false
  @Field var italic: Bool = false
  @Field var code: Bool = false
  @Field var link: String? = nil
  /// A list bullet/number plus its tab: drawn in `markerColor`, excluded from copied text.
  @Field var marker: Bool = false
  /// Displayed upper-cased; copied text keeps the original case.
  @Field var upper: Bool = false
  @Field var color: UIColor? = nil
  @Field var indent: Double = 0
  @Field var firstIndent: Double = 0
  @Field var spaceAfter: Double = 0
}

extension SelectableRun: Equatable {
  static func == (a: SelectableRun, b: SelectableRun) -> Bool {
    a.text == b.text && a.bold == b.bold && a.italic == b.italic && a.code == b.code && a.link == b.link
      && a.marker == b.marker && a.upper == b.upper && a.color == b.color && a.indent == b.indent
      && a.firstIndent == b.firstIndent && a.spaceAfter == b.spaceAfter
  }
}

private extension NSAttributedString.Key {
  /// Marks list markers so copy/quote can skip them.
  static let mvMarker = NSAttributedString.Key("mvMarker")
  /// The un-transformed text of a run whose display differs (upper-cased).
  static let mvOriginal = NSAttributedString.Key("mvOriginal")
}

/// `UITextView` whose Copy writes the selection without list markers (and with upper-cased
/// runs restored to their original case). Without markers or transforms in the selection it
/// defers to the system copy, which keeps the rich text (links) on the pasteboard.
private final class MvTextView: UITextView {
  var copyTextProvider: ((NSRange) -> String?)?

  override func copy(_ sender: Any?) {
    let range = selectedRange
    if range.length > 0, let text = copyTextProvider?(range) {
      UIPasteboard.general.string = text
      return
    }
    super.copy(sender)
  }
}

/// A non-editable, non-scrolling `UITextView` that renders one transcript block (paragraph,
/// heading, list, quote, code body or table row) from pre-styled runs. Selection is native —
/// magnifier, handles, and the system callout — and a custom "Quote" action reports the
/// selected substring to JS.
final class MvSelectableTextView: ExpoView, UITextViewDelegate {
  let onQuote = EventDispatcher()
  let onSize = EventDispatcher()
  let onLinkPress = EventDispatcher()

  private let textView = MvTextView()

  private var runs: [SelectableRun] = []
  private var lastHeight: CGFloat = -1
  private var lastWidth: CGFloat = -1
  private var lastContentWidth: CGFloat = -1
  private var sizeReportPending = false
  private var renderDirty = false

  // Expo re-applies every prop on each update, equal or not. A setter that rebuilds the text
  // for an unchanged value would reset the reader's selection, so each one compares first.
  var textColor: UIColor = .label { didSet { if oldValue != textColor { render() } } }
  var linkColor: UIColor = .systemBlue { didSet { if oldValue != linkColor { render() } } }
  var codeColor: UIColor = .label { didSet { if oldValue != codeColor { render() } } }
  var codeBackground: UIColor = .clear { didSet { if oldValue != codeBackground { render() } } }
  var fontSize: CGFloat = 15.5 { didSet { if oldValue != fontSize { render() } } }
  var lineHeightPt: CGFloat = 23.5 { didSet { if oldValue != lineHeightPt { render() } } }
  var markerColor: UIColor = .secondaryLabel { didSet { if oldValue != markerColor { render() } } }
  var fontFamily: String? = nil { didSet { if oldValue != fontFamily { render() } } }
  var letterSpacing: CGFloat = 0 { didSet { if oldValue != letterSpacing { render() } } }
  var tabStopLocations: [CGFloat] = [] { didSet { if oldValue != tabStopLocations { render() } } }
  /// False keeps every line on one line (code, table rows); the view then reports its
  /// content width so JS can size it and let a horizontal scroll view pan it.
  var wrapsLines: Bool = true { didSet { if oldValue != wrapsLines { render() } } }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    textView.isEditable = false
    textView.isSelectable = true
    textView.isScrollEnabled = false
    textView.backgroundColor = .clear
    textView.textContainerInset = .zero
    textView.textContainer.lineFragmentPadding = 0
    textView.dataDetectorTypes = []
    textView.adjustsFontForContentSizeCategory = false
    textView.delegate = self
    textView.copyTextProvider = { [weak self] range in self?.filteredCopyText(in: range) }
    addSubview(textView)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    flushRender()
    textView.frame = bounds
    scheduleSizeReport()
  }

  func setRuns(_ value: [SelectableRun]) {
    guard value != runs else { return }
    runs = value
    render()
  }

  /// Every prop setter lands here. Expo applies a dozen props in a row on mount and each one
  /// used to rebuild the whole attributed string (and reset the selection); now they only mark
  /// the text dirty and the single rebuild happens at the next layout, or at the next size
  /// measurement if that comes first.
  private func render() {
    renderDirty = true
    setNeedsLayout()
    scheduleSizeReport()
  }

  /// Rebuilds the text only when it really differs from what is showing, and carries a
  /// selection across a change that leaves the selected text where it was (a streaming
  /// block growing at its end). Assigning `attributedText` otherwise collapses the selection.
  private func flushRender() {
    guard renderDirty else { return }
    renderDirty = false
    let next = buildAttributed()
    let current: NSAttributedString? = textView.attributedText
    if let current, current.isEqual(to: next) { return }
    let selection = textView.selectedRange
    textView.attributedText = next
    if let kept = preservedSelection(selection, oldText: (current?.string ?? "") as NSString, newText: next.string as NSString) {
      textView.selectedRange = kept
    }
  }

  private func paragraphStyle(for run: SelectableRun) -> NSParagraphStyle {
    let p = NSMutableParagraphStyle()
    p.minimumLineHeight = lineHeightPt
    p.maximumLineHeight = lineHeightPt
    p.paragraphSpacing = CGFloat(run.spaceAfter)
    if run.indent > 0 || run.firstIndent > 0 {
      p.headIndent = CGFloat(run.indent)
      p.firstLineHeadIndent = CGFloat(run.firstIndent)
    }
    if !tabStopLocations.isEmpty {
      p.tabStops = tabStopLocations.map { NSTextTab(textAlignment: .left, location: $0) }
    } else if run.indent > 0 {
      // A list marker's tab lands on the hanging indent, so wrapped lines align with the text.
      p.tabStops = [NSTextTab(textAlignment: .left, location: CGFloat(run.indent))]
    }
    if !wrapsLines { p.lineBreakMode = .byClipping }
    return p
  }

  private func baseFont() -> UIFont {
    if let fontFamily, let font = UIFont(name: fontFamily, size: fontSize) { return font }
    return UIFont.systemFont(ofSize: fontSize)
  }

  private func attributes(for run: SelectableRun) -> [NSAttributedString.Key: Any] {
    var font = baseFont()
    var color = run.color ?? textColor
    var background: UIColor?

    if run.code {
      font = UIFont.monospacedSystemFont(ofSize: fontSize - 3, weight: .regular)
      color = codeColor
      background = codeBackground
    } else {
      var traits: UIFontDescriptor.SymbolicTraits = []
      if run.bold { traits.insert(.traitBold) }
      if run.italic { traits.insert(.traitItalic) }
      if !traits.isEmpty { font = font.withTraits(traits) }
    }

    var attrs: [NSAttributedString.Key: Any] = [
      .font: font,
      .foregroundColor: color,
      .paragraphStyle: paragraphStyle(for: run),
    ]
    if letterSpacing != 0 { attrs[.kern] = letterSpacing }
    if run.marker {
      attrs[.foregroundColor] = markerColor
      attrs[.mvMarker] = true
    }
    if run.upper { attrs[.mvOriginal] = run.text }
    if let link = run.link, let url = URL(string: link) {
      attrs[.link] = url
      attrs[.foregroundColor] = linkColor
      attrs[.underlineStyle] = NSUnderlineStyle.single.rawValue
      attrs[.underlineColor] = linkColor
    }
    if let background { attrs[.backgroundColor] = background }
    return attrs
  }

  private func buildAttributed() -> NSAttributedString {
    let result = NSMutableAttributedString()
    for run in runs {
      let shown = run.upper ? run.text.uppercased() : run.text
      result.append(NSAttributedString(string: shown, attributes: attributes(for: run)))
    }
    return result
  }

  /// The selection as plain text with list markers dropped and upper-cased runs restored.
  /// Returns nil when the selection has neither, so the system copy (rich text) can run.
  private func filteredCopyText(in range: NSRange) -> String? {
    let storage = textView.textStorage
    guard range.location != NSNotFound, NSMaxRange(range) <= storage.length else { return nil }
    var out = ""
    var changed = false
    storage.enumerateAttributes(in: range, options: []) { attrs, subrange, _ in
      if attrs[.mvMarker] != nil {
        changed = true
        return
      }
      if let original = attrs[.mvOriginal] as? String {
        var runRange = NSRange(location: 0, length: 0)
        _ = storage.attribute(.mvOriginal, at: subrange.location, longestEffectiveRange: &runRange, in: NSRange(location: 0, length: storage.length))
        if NSEqualRanges(runRange, subrange) {
          out += original
          changed = true
          return
        }
      }
      out += storage.attributedSubstring(from: subrange).string
    }
    return changed ? out : nil
  }

  /// What Quote hands to the composer: the selection as the reader would copy it.
  private func quotedText(in range: NSRange) -> String {
    filteredCopyText(in: range) ?? (textView.text as NSString).substring(with: range)
  }

  /// Six prop `didSet`s plus `layoutSubviews` each want to re-measure in one runloop, and
  /// mid-render the text view is briefly empty (a degenerate one-line height). Emitting every
  /// one flip-flopped the row height each streaming tick, and the transcript's
  /// `maintainVisibleContentPosition` re-anchored on each flip — the viewport jumped on its own.
  /// Coalesce to a single post-settle measurement and only surface a genuine height change.
  private func scheduleSizeReport() {
    guard !sizeReportPending else { return }
    sizeReportPending = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.sizeReportPending = false
      self.reportSizeIfChanged()
    }
  }

  private func reportSizeIfChanged() {
    flushRender()
    let width = bounds.width
    // A run whose text is momentarily empty (between streamed tokens) measures a degenerate
    // sub-line height; skip it so the streaming tail doesn't flicker its height.
    guard width > 0, runs.contains(where: { !$0.text.isEmpty }) else { return }
    // Unwrapped blocks are as wide as their longest line; measure that directly (the
    // bounding rect of the attributed text) and lay the height out at exactly that width.
    // The extra point absorbs sub-pixel rounding so the last glyph never wraps or clips, and
    // the indent allowance covers a bounding rect that leaves the first-line indent out.
    let indentAllowance = CGFloat(runs.map { max($0.firstIndent, $0.indent) }.max() ?? 0)
    let contentWidth: CGFloat = wrapsLines
      ? width
      : ceil(
        textView.attributedText.boundingRect(
          with: CGSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude),
          options: [.usesLineFragmentOrigin, .usesFontLeading],
          context: nil
        ).width
      ) + indentAllowance + 1
    let fitted = ceil(
      textView.sizeThatFits(CGSize(width: wrapsLines ? width : contentWidth, height: .greatestFiniteMagnitude)).height
    )
    guard
      abs(fitted - lastHeight) > 0.5 || width != lastWidth || abs(contentWidth - lastContentWidth) > 0.5
    else { return }
    lastHeight = fitted
    lastWidth = width
    lastContentWidth = contentWidth
    onSize(["height": fitted, "width": contentWidth])
  }

  // MARK: - UITextViewDelegate

  @available(iOS 16.0, *)
  func textView(
    _ textView: UITextView,
    editMenuForTextIn range: NSRange,
    suggestedActions: [UIMenuElement]
  ) -> UIMenu? {
    guard range.length > 0 else { return UIMenu(children: suggestedActions) }
    let selected = quotedText(in: range)
    let quote = UIAction(title: "Quote") { [weak self] _ in
      self?.onQuote(["text": selected])
      self?.textView.selectedTextRange = nil
    }
    return UIMenu(children: [quote] + suggestedActions)
  }

  func textView(
    _ textView: UITextView,
    shouldInteractWith URL: URL,
    in characterRange: NSRange,
    interaction: UITextItemInteraction
  ) -> Bool {
    // Tap opens in-app (JS routes the scheme). Long-press falls through to the system
    // link menu — Copy Link, Share, Open — so no JS action sheet is needed.
    if interaction == .invokeDefaultAction {
      onLinkPress(["url": URL.absoluteString])
      return false
    }
    return true
  }
}

private extension UIFont {
  func withTraits(_ traits: UIFontDescriptor.SymbolicTraits) -> UIFont {
    let combined = fontDescriptor.symbolicTraits.union(traits)
    guard let descriptor = fontDescriptor.withSymbolicTraits(combined) else { return self }
    return UIFont(descriptor: descriptor, size: pointSize)
  }
}
