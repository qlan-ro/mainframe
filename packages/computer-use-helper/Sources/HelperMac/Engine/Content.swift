/// What a window says, to tell whether what an action brings is there yet.
struct Content: Equatable {
    private var all = 0
    private var ofPages: Int?
    private var controlsAround = 0
    private(set) var focused: Element?

    mutating func add(_ item: Item, isInPage: Bool) {
        if item.isFocused { focused = item.element }
        func added(to sum: Int) -> Int {
            var hasher = Hasher()
            hasher.combine(sum)
            hasher.combine(item.element)
            hasher.combine([item.label, item.value ?? ""])
            hasher.combine(item.isEnabled)
            return hasher.finalize()
        }
        all = added(to: all)
        if isInPage { ofPages = added(to: ofPages ?? 0) } else if ElementReader.isControl(item) { controlsAround += 1 }
    }

    /// Around a page, a browser shows its new title and address before the page itself is new. And an
    /// app takes the focus away before its new window is there.
    func isNews(since old: Content, afterKey: Bool) -> Bool {
        if afterKey, let focused, focused != old.focused { return true }
        guard let ofPages, let before = old.ofPages else { return all != old.all }
        return ofPages != before || controlsAround != old.controlsAround
    }
}
