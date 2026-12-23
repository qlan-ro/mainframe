import Foundation
import os

/// Listens for the daemon and serves one at a time.
public final class Server: @unchecked Sendable {
    public struct Settings: Sendable {
        public var helperVersion: String
        public var timing = Timing()
        public var peer: any PeerCheck

        public init(helperVersion: String, timing: Timing = Timing(), peer: any PeerCheck) {
            self.helperVersion = helperVersion
            self.timing = timing
            self.peer = peer
        }
    }

    private let folder: DataFolder
    private let settings: Settings
    private let session: Session
    private let otherVersion: @MainActor () -> Void
    private let lock = NSLock()
    private var current: Connection?
    private let log = Logger(subsystem: "ro.qlan.mainframe.computer-helper", category: "server")

    /// `otherVersion` is called when a verified daemon speaks another protocol: the helper has to
    /// quit then.
    public init(
        folder: DataFolder, settings: Settings, session: Session, otherVersion: @escaping @MainActor () -> Void
    ) {
        self.folder = folder
        self.settings = settings
        self.session = session
        self.otherVersion = otherVersion
    }

    public func start() throws {
        let listener = try folder.listen()
        Thread.detachNewThread { [self] in
            while true {
                let fd = accept(listener, nil, nil)
                if fd >= 0 {
                    let connection = Connection(fd)
                    Thread.detachNewThread { self.serve(connection) }
                } else if errno != EINTR, errno != ECONNABORTED {
                    // Out of descriptors, for one: without a pause this would spin.
                    usleep(100_000)
                }
            }
        }
    }

    /// Before the helper quits: nobody finds the socket any more, and the daemon sees the end.
    public func stop() {
        folder.deleteSocket()
        let connection = lock.withLock { current }
        connection?.flush()
        connection?.close()
    }

    private func serve(_ connection: Connection) {
        let timing = settings.timing
        connection.limit(to: timing.handshake)
        // Both before it may take the one place, so nobody can keep the daemon out.
        guard connection.accepts(settings.peer), take(connection) else {
            log.notice("refused a connection")
            return connection.close()
        }
        defer {
            connection.close()
            lock.withLock { current = nil }
        }
        let missing = onMain { self.session.missing }
        connection.send(.hello(helperVersion: settings.helperVersion, missing: missing))
        guard case .hello(let version, let switchId) = try? connection.receive() else { return }
        guard version == Limits.protocolVersion else {
            connection.flush()
            return onMain { self.otherVersion() }
        }
        connection.limit(to: timing.silence)
        let heartbeat = beat(connection)
        defer { heartbeat.cancel() }
        onMain { self.session.connected(switchId: switchId) { connection.send($0) } }
        receive(from: connection)
        onMain { self.session.disconnected() }
    }

    private func take(_ connection: Connection) -> Bool {
        lock.withLock {
            guard current == nil else { return false }
            current = connection
            return true
        }
    }

    private func receive(from connection: Connection) {
        do {
            while true {
                let message = try connection.receive()
                DispatchQueue.main.async { MainActor.assumeIsolated { self.session.handle(message) } }
            }
        } catch {
            log.notice("the connection ended: \(String(describing: error), privacy: .public)")
        }
    }

    /// On a queue of its own, so nothing the helper does can delay a beat.
    private func beat(_ connection: Connection) -> any DispatchSourceTimer {
        let timer = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "heartbeat", qos: .userInteractive))
        timer.schedule(deadline: .now(), repeating: settings.timing.heartbeat)
        timer.setEventHandler { connection.send(.ping) }
        timer.resume()
        return timer
    }

    private func onMain<Value: Sendable>(_ body: @escaping @MainActor () -> Value) -> Value {
        DispatchQueue.main.sync { MainActor.assumeIsolated(body) }
    }
}
