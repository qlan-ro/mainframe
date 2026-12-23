import Foundation
import HelperCore

struct Failure: Error, CustomStringConvertible {
    let description: String
}

typealias Message = [String: Any]

/// Plays the daemon against a running helper: one connection, one chat, one request at a time.
final class Client: @unchecked Sendable {
    private static let chat = "measure"
    private let socket: Int32
    private let lock = NSLock()
    private var lastId = 0
    private var grant = ""

    init(dataFolder: String) throws {
        let path = dataFolder + "/computer/helper.sock"
        socket = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        guard path.utf8.count < MemoryLayout.size(ofValue: address.sun_path) else {
            throw Failure(description: "the data folder's path is too long")
        }
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: path.utf8) }
        let size = socklen_t(MemoryLayout<sockaddr_un>.size)
        let result = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(socket, $0, size) }
        }
        guard result == 0 else { throw Failure(description: "no helper listens on \(path)") }
        try send(["type": "hello", "protocol": Limits.protocolVersion, "daemonVersion": "measure", "switchId": "measure"])
        Thread.detachNewThread { [self] in
            while (try? send(["type": "ping", "chatId": Self.chat])) != nil { sleep(1) }
        }
        try waitForSwitch()
    }

    /// The person confirms once that Computer Use is on.
    private func waitForSwitch() throws {
        while true {
            let message = try JSONSerialization.jsonObject(with: try receive()) as? Message
            guard message?["type"] as? String == "switch" else { continue }
            if message?["state"] as? String == "on" { return }
            if message?["state"] as? String == "refused" { throw Failure(description: "Computer Use stayed off") }
        }
    }

    /// Waits for the person's answer in the helper's panel.
    func request(_ bundleId: String) throws {
        let app = ["bundleId": bundleId]
        let reply = try ask("requestApp", ["chatTitle": "Measure speed", "app": app, "mode": "seeAndControl"]).reply
        let answer = reply["answer"] as? Message ?? [:]
        guard let id = answer["grantId"] as? String else {
            throw Failure(description: "no approval: \(answer["answer"] ?? reply)")
        }
        grant = id
    }

    /// The reply, how many milliseconds it took and how many bytes it had.
    func ask(_ type: String, _ fields: Message = [:]) throws -> (reply: Message, ms: Double, bytes: Int) {
        lastId += 1
        var message = fields
        (message["type"], message["id"], message["chatId"], message["grantId"]) = (type, lastId, Self.chat, grant)
        let start = DispatchTime.now()
        try send(message)
        while true {
            let body = try receive()
            let end = DispatchTime.now()
            guard let reply = try JSONSerialization.jsonObject(with: body) as? Message else { continue }
            if reply["id"] as? Int == lastId {
                return (reply, Double(end.uptimeNanoseconds - start.uptimeNanoseconds) / 1e6, body.count)
            }
        }
    }

    private func send(_ message: Message) throws {
        let body = try JSONSerialization.data(withJSONObject: message)
        let frame = withUnsafeBytes(of: UInt32(body.count).bigEndian) { Data($0) } + body
        let sent = lock.withLock { frame.withUnsafeBytes { write(socket, $0.baseAddress, $0.count) } }
        guard sent == frame.count else { throw Failure(description: "the helper is gone") }
    }

    private func receive() throws -> Data {
        try read(try read(4).reduce(0) { $0 << 8 | Int($1) })
    }

    private func read(_ count: Int) throws -> Data {
        var data = Data(count: count)
        let got = data.withUnsafeMutableBytes { recv(socket, $0.baseAddress, count, MSG_WAITALL) }
        guard got == count else { throw Failure(description: "the helper closed the connection") }
        return data
    }
}
