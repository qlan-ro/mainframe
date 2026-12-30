/// A window as one look found it, or what changed in it since another.
public struct Seen: Equatable, Sendable, Encodable {
    public struct Image: Equatable, Sendable, Encodable {
        public let mimeType: String
        public let width: Int
        public let height: Int
        /// Base64.
        public let data: String

        public init(mimeType: String, width: Int, height: Int, data: String) {
            self.mimeType = mimeType
            self.width = width
            self.height = height
            self.data = data
        }
    }

    public struct Element: Equatable, Sendable, Encodable {
        /// The same as long as it is the same element, from look to look.
        public let id: String
        public let role: String
        public let label: String
        public let value: String?
        /// x, y, width, height in the image's pixels.
        public let frame: [Int]
        public let enabled: Bool
        /// Missing instead of false.
        public let focused: Bool?
        public let selected: Bool?
        /// In a list of changes: the element a new one comes right after. Missing when that is new too.
        public var after: String?

        public init(
            id: String, role: String, label: String, value: String?, frame: [Int], enabled: Bool, isFocused: Bool = false,
            isSelected: Bool = false, after: String? = nil
        ) {
            self.id = id
            self.role = role
            self.label = label
            self.value = value
            self.frame = frame
            self.enabled = enabled
            self.focused = isFocused ? true : nil
            self.selected = isSelected ? true : nil
            self.after = after
        }

        /// Whether it reads the same. Where it is matters only next to an image.
        func isSame(as other: Element, withFrame: Bool) -> Bool {
            role == other.role && label == other.label && value == other.value && enabled == other.enabled
                && focused == other.focused && selected == other.selected && (!withFrame || frame == other.frame)
        }
    }

    public let observationId: String
    public let truncated: Bool
    public var image: Image?
    public var elements: [Element]
    /// The look that `elements` lists the changes since. Missing for a whole list.
    public var since: String?
    /// What was in that look and is gone.
    public var removed: [String]?

    public init(observationId: String, truncated: Bool, image: Image?, elements: [Element]) {
        self.observationId = observationId
        self.truncated = truncated
        self.image = image
        self.elements = elements
    }

    /// Only what is new, gone or different since `old`, or everything when that is most of it.
    /// `old` without `hadImage` was read without any frames, so an image needs the whole list.
    func changes(since old: Seen, hadImage: Bool) -> Seen {
        if image != nil, !hadImage { return self }
        let before = Dictionary(old.elements.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var changed: [Element] = []
        var last = (id: "", isNew: false)
        for var element in elements {
            let known = before[element.id]
            if known == nil, !last.isNew { element.after = last.id }
            if known?.isSame(as: element, withFrame: image != nil) != true { changed.append(element) }
            last = (element.id, known == nil)
        }
        let now = Set(elements.map(\.id))
        let removed = old.elements.map(\.id).filter { !now.contains($0) }
        guard changed.count * 2 <= elements.count, removed.count <= elements.count else { return self }
        var changes = self
        (changes.elements, changes.since, changes.removed) = (changed, old.observationId, removed)
        return changes
    }
}
