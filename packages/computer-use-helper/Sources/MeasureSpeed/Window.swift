/// The approved window as an agent knows it, kept up to date from every reply.
final class Window {
    let client: Client
    private var id = ""
    private var elements: [(id: String, role: String, label: String)] = []

    init(_ client: Client) { self.client = client }

    func look(image: Bool = false) throws -> Sample {
        let (reply, ms, bytes) = try client.ask("observe", ["image": image])
        guard let seen = reply["observation"] as? Message else {
            throw Failure(description: "no look: \(reply["reason"] ?? reply)")
        }
        absorb(seen)
        return Sample(ms: ms, bytes: bytes, seen)
    }

    /// Acts and gets the window as it is afterwards.
    func act(_ actions: [Message]) throws -> Sample {
        let (reply, ms, bytes) = try client.ask("act", ["observationId": id, "actions": actions])
        let outcomes = reply["outcomes"] as? [Message] ?? []
        let isDone = !outcomes.isEmpty && outcomes.allSatisfy { $0["status"] as? String == "done" }
        guard let seen = reply["observation"] as? Message else {
            throw Failure(description: "no view: \(reply["noView"] ?? reply["reason"] ?? reply)")
        }
        absorb(seen)
        var sample = Sample(ms: ms, bytes: bytes, seen)
        sample.isDone = isDone
        return sample
    }

    func element(_ label: String) throws -> String {
        guard let found = elements.first(where: { $0.label == label && $0.role != "staticText" }) else {
            throw Failure(description: "nothing here is called \(label)")
        }
        return found.id
    }

    private func absorb(_ seen: Message) {
        id = seen["observationId"] as? String ?? ""
        let sent = (seen["elements"] as? [Message] ?? []).map {
            (id: $0["id"] as? String ?? "", role: $0["role"] as? String ?? "", label: $0["label"] as? String ?? "")
        }
        var gone = Set(seen["removed"] as? [String] ?? [])
        gone.formUnion(sent.map(\.id))
        elements = seen["since"] == nil ? sent : elements.filter { !gone.contains($0.id) } + sent
    }
}

struct Sample {
    let ms: Double
    let bytes: Int
    let seen: Message
    var isDone = true

    init(ms: Double, bytes: Int, _ seen: Message) { (self.ms, self.bytes, self.seen) = (ms, bytes, seen) }

    private var image: Message? { seen["image"] as? Message }
    var textBytes: Int { bytes - ((image?["data"] as? String)?.utf8.count ?? 0) }
    var elements: Int { (seen["elements"] as? [Message])?.count ?? 0 }
    var imageSize: String {
        image.map { "\($0["width"] ?? 0)x\($0["height"] ?? 0)" } ?? "-"
    }
}
