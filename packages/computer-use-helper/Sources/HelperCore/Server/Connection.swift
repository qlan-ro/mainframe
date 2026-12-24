import Foundation

/// One accepted socket: blocking reads on the caller's thread, writes in order on their own.
final class Connection: @unchecked Sendable {
    private let fd: Int32
    private let writer = DispatchQueue(label: "writer", qos: .userInitiated)
    private let lock = NSLock()
    private var isOpen = true

    init(_ fd: Int32) {
        self.fd = fd
        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
    }

    deinit { Darwin.close(fd) }

    func accepts(_ peer: any PeerCheck) -> Bool { isSameLogin(fd) && peer.accepts(fd) }

    /// How long a read or a write may wait for the other side.
    func limit(to seconds: Double) {
        var time = timeval(tv_sec: Int(seconds), tv_usec: Int32((seconds - seconds.rounded(.down)) * 1e6))
        for option in [SO_RCVTIMEO, SO_SNDTIMEO] {
            setsockopt(fd, SOL_SOCKET, option, &time, socklen_t(MemoryLayout<timeval>.size))
        }
    }

    func receive() throws -> Incoming { try Frame.decode(Incoming.self, read: read) }

    func send(_ message: Outgoing) {
        writer.async { [self] in
            do {
                try write(Frame.encode(message))
            } catch {
                close()
            }
        }
    }

    /// Waits until everything sent so far is written.
    func flush() { writer.sync {} }

    /// Ends the connection for both sides. The descriptor itself lives as long as this object, so
    /// no other file can get its number while a thread still uses it.
    func close() {
        lock.withLock {
            guard isOpen else { return }
            isOpen = false
            shutdown(fd, SHUT_RDWR)
        }
    }

    private func read(_ count: Int) throws -> Data {
        var data = Data(count: count)
        var done = 0
        while done < count {
            let got = data.withUnsafeMutableBytes { Darwin.read(fd, $0.baseAddress! + done, count - done) }
            if got < 0, errno == EINTR { continue }
            if got < 0, errno == EAGAIN { throw FrameError.timedOut }
            guard got > 0 else { throw FrameError.closed }
            done += got
        }
        return data
    }

    private func write(_ data: Data) throws {
        var done = 0
        while done < data.count {
            let put = data.withUnsafeBytes { Darwin.write(fd, $0.baseAddress! + done, data.count - done) }
            if put < 0, errno == EINTR { continue }
            guard put > 0 else { throw FrameError.closed }
            done += put
        }
    }
}
