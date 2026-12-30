/// The IDs of the elements of one app. An element keeps its ID from look to look, and no ID is ever
/// used for another one.
struct Names {
    private var ids: [Element: (id: String, axRole: String)] = [:]
    private var count = 0

    mutating func name(_ items: [Item]) -> [String] {
        let names = items.map { name($0) }
        if ids.count > 4_000 {
            let present = Set(items.map(\.element))
            ids = ids.filter { present.contains($0.key) }
        }
        return names
    }

    mutating func name(_ item: Item) -> String {
        if let known = ids[item.element], known.axRole == item.axRole { return known.id }
        count += 1
        ids[item.element] = ("e\(count)", item.axRole)
        return "e\(count)"
    }
}
