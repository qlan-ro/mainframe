import Foundation
import HelperFakes
import Security
import Testing

@testable import HelperCore

/// The daemon's end of the socket.
final class Client: @unchecked Sendable {
    private let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    private let lock = NSLock()
    private var isAlive = false

    init(_ path: String) throws {
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: path.utf8) }
        let isConnected = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) == 0 }
        }
        try #require(isConnected)
        var time = timeval(tv_sec: 5, tv_usec: 0)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &time, socklen_t(MemoryLayout<timeval>.size))
        signal(SIGPIPE, SIG_IGN)
    }

    deinit { close(fd) }

    func send(_ json: String) {
        let frame = withUnsafeBytes(of: UInt32(json.utf8.count).bigEndian) { Data($0) } + Data(json.utf8)
        _ = lock.withLock { frame.withUnsafeBytes { write(fd, $0.baseAddress, $0.count) } }
    }

    /// Sends its beats, as the daemon does, until `fallSilent`.
    func stayAlive() {
        lock.withLock { isAlive = true }
        Thread.detachNewThread { [weak self] in
            while let self, self.lock.withLock({ self.isAlive }) {
                self.send(#"{ "type": "ping", "chatId": "chat" }"#)
                usleep(100_000)
            }
        }
    }

    func fallSilent() { lock.withLock { isAlive = false } }

    /// The next message's type, or `nil` at the end.
    func next() -> String? {
        guard let head = read(4), let body = read(head.reduce(0) { $0 << 8 | Int($1) }) else { return nil }
        return (try? JSONSerialization.jsonObject(with: body) as? [String: Any])?["type"] as? String
    }

    /// Off the main thread, which the server needs.
    func types(_ count: Int) async -> [String] {
        await withCheckedContinuation { done in
            Thread.detachNewThread { done.resume(returning: (0..<count).compactMap { _ in self.next() }) }
        }
    }

    /// Whether a message of this type comes, whatever comes before it.
    func hears(_ type: String) async -> Bool {
        let end = Date(timeIntervalSinceNow: 30)
        return await withCheckedContinuation { done in
            Thread.detachNewThread {
                while Date() < end, let next = self.next() {
                    if next == type { return done.resume(returning: true) }
                }
                done.resume(returning: false)
            }
        }
    }

    private func read(_ count: Int) -> Data? {
        var data = Data(count: count)
        var got = 0
        while got < count {
            let part = data.withUnsafeMutableBytes { Darwin.read(fd, $0.baseAddress! + got, count - got) }
            guard part > 0 else { return nil }
            got += part
        }
        return data
    }
}

/// In `/tmp`, because macOS limits a socket's path to 103 bytes.
private final class ShortFolder: Sendable {
    let path = "/tmp/cu-\(UUID().uuidString.prefix(8))"

    init() throws { try FileManager.default.createDirectory(atPath: path, withIntermediateDirectories: false) }

    deinit { try? FileManager.default.removeItem(atPath: path) }
}

@MainActor struct ServerTests {
    let rig = Rig()
    private let short: ShortFolder
    var data: String { short.path }
    var hello: String { #"{ "type": "hello", "protocol": 1, "daemonVersion": "t", "switchId": "s_1" }"# }

    init() throws { short = try ShortFolder() }

    private struct Nobody: PeerCheck {
        func accepts(_: Int32) -> Bool { false }
    }

    private func serve(
        _ peer: any PeerCheck = AnyDaemonOfThisLogin(), silence: Double = 60, otherVersion: @escaping @MainActor () -> Void = {}
    ) throws -> (Server, String) {
        var timing = Timing()
        timing.heartbeat = 0.05
        timing.silence = silence
        let folder = try DataFolder(in: data)
        let settings = Server.Settings(helperVersion: "1", timing: timing, peer: peer)
        let server = Server(folder: folder, settings: settings, session: rig.session, otherVersion: otherVersion)
        try server.start()
        return (server, folder.socket)
    }

    @Test func oneDaemonIsServedAndASecondOneIsClosed() async throws {
        let (server, socket) = try serve()
        let daemon = try Client(socket)
        daemon.send(hello)
        #expect(await daemon.types(2).first == "hello")
        #expect(try await Client(socket).types(1) == [])
        daemon.send(#"{ "type": "status", "id": 7 }"#)
        #expect(await daemon.hears("status"))
        server.stop()
        #expect(!FileManager.default.fileExists(atPath: socket))
    }

    @Test func anUnverifiedPeerHearsNothing() async throws {
        #expect(try await Client(try serve(Nobody()).1).types(1) == [])
        #expect(try await Client(try serve(SameTeamDaemon()).1).types(1) == [])
    }

    @Test func aBusyHelperStillSendsItsHeartbeat() async throws {
        let daemon = try Client(try serve().1)
        daemon.send(hello)
        #expect(await daemon.types(2).first == "hello")
        let beats = Counter()
        Thread.detachNewThread { while let type = daemon.next() { if type == "ping" { beats.add() } } }
        usleep(400_000)
        #expect(beats.value >= 4)
    }

    @Test func silenceOrAnUnreadableFrameEndsTheConnectionAndTheGrant() async throws {
        let (_, socket) = try serve(silence: 1)
        for message in ["not json", nil] {
            let daemon = try Client(socket)
            daemon.send(hello)
            daemon.stayAlive()
            daemon.send(
                #"{ "type": "requestApp", "id": 1, "chatId": "chat", "chatTitle": "", "app": { "bundleId": "a.b" }, "mode": "seeOnly" }"#)
            try await rig.untilPanel()
            rig.panels.press(.seeOnly)
            try await rig.until("a grant") { rig.sign.isShown }
            daemon.fallSilent()
            message.map(daemon.send)
            try await rig.until("the end of the grant") { !rig.sign.isShown }
        }
    }

    @Test func anotherVersionIsGreetedAndThenTheHelperQuits() async throws {
        let quits = Counter()
        let daemon = try Client(try serve { quits.add() }.1)
        daemon.send(#"{ "type": "hello", "protocol": 2 }"#)
        #expect(await daemon.types(1) == ["hello"])
        try await rig.until("the end") { quits.value == 1 }
    }

    @Test func theFolderIsPrivateAndServesOneHelper() throws {
        let folder = try DataFolder(in: data)
        #expect(try FileManager.default.attributesOfItem(atPath: folder.path)[.posixPermissions] as? Int == 0o700)
        try folder.takeLock()
        #expect(throws: FolderError.taken) { try folder.takeLock() }
        // Left behind by a crash.
        try Data().write(to: URL(filePath: folder.socket))
        close(try folder.listen())

        chmod(folder.path, 0o755)
        #expect(throws: FolderError.notPrivate) { try DataFolder(in: data) }
        let link = data + "/link"
        try FileManager.default.createDirectory(atPath: link, withIntermediateDirectories: false)
        try FileManager.default.createSymbolicLink(atPath: link + "/computer", withDestinationPath: folder.path)
        #expect(throws: FolderError.notPrivate) { try DataFolder(in: link) }
        #expect(throws: FolderError.pathTooLong) { try DataFolder(in: "/" + String(repeating: "a", count: 90)) }
    }

    @Test func aPeerIsJudgedByItsOwnSignature() async throws {
        let listener = try DataFolder(in: data).listen()
        let nc = Process()
        nc.executableURL = URL(filePath: "/usr/bin/nc")
        nc.arguments = ["-U", data + "/computer/helper.sock"]
        nc.standardInput = Pipe()
        try nc.run()
        let peer = accept(listener, nil, nil)
        defer { close(peer) }
        let code = try #require(SameTeamDaemon.code(behind: peer))
        func fits(_ text: String) -> Bool {
            var requirement: SecRequirement?
            SecRequirementCreateWithString(text as CFString, [], &requirement)
            return SecCodeCheckValidity(code, [], requirement) == errSecSuccess
        }
        #expect(fits(#"identifier "com.apple.nc" and anchor apple"#) && !fits(#"identifier "com.apple.cat""#))
        #expect(isSameLogin(peer) && !SameTeamDaemon().accepts(peer))
        nc.terminate()
        nc.waitUntilExit()
        #expect(SameTeamDaemon.code(behind: peer) == nil)
    }

    @Test func aDaemonThatLoadsForeignCodeIsRefused() {
        #expect(!SameTeamDaemon.isClosed(["com.apple.security.cs.disable-library-validation": true]))
        #expect(!SameTeamDaemon.isClosed(["com.apple.security.get-task-allow": true]))
        #expect(SameTeamDaemon.isClosed(["com.apple.security.cs.allow-jit": true, "com.apple.security.get-task-allow": false]))
    }

    @Test func onlyADeveloperIDOfTheSameTeamFitsTheRequirement() {
        #expect(SameTeamDaemon.requirement(team: "ABCDE12345") != nil)
        for team in ["", #"A" or anchor apple"#] { #expect(SameTeamDaemon.requirement(team: team) == nil) }
    }
}
