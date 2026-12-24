import Foundation

public enum FolderError: Error, Equatable {
    /// Not a real folder that only this login can open.
    case notPrivate
    case pathTooLong
    /// Another helper serves this data folder.
    case taken
    case system(Int32)
}

/// `<data folder>/computer`, with the helper's lock and socket.
public struct DataFolder: Sendable {
    public let path: String

    var socket: String { path + "/helper.sock" }
    var lock: String { path + "/helper.lock" }

    /// Creates the folder when it is missing, and refuses one another login could reach.
    public init(in dataFolder: String) throws {
        path = dataFolder + "/computer"
        // One byte of `sun_path` is the end of the string.
        guard socket.utf8.count <= 103 else { throw FolderError.pathTooLong }
        if mkdir(path, 0o700) != 0, errno != EEXIST { throw FolderError.system(errno) }
        var info = stat()
        guard lstat(path, &info) == 0 else { throw FolderError.system(errno) }
        let isPrivate = info.st_mode & S_IFMT == S_IFDIR && info.st_uid == geteuid() && info.st_mode & 0o077 == 0
        guard isPrivate else { throw FolderError.notPrivate }
    }

    /// Keeps other helpers away from this folder for as long as the process lives.
    public func takeLock() throws {
        let fd = open(lock, O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { throw FolderError.system(errno) }
        guard flock(fd, LOCK_EX | LOCK_NB) == 0 else {
            close(fd)
            throw FolderError.taken
        }
    }

    /// Only whoever holds the lock may call this: it deletes a socket a crash left behind.
    func listen() throws -> Int32 {
        unlink(socket)
        let fd = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { throw FolderError.system(errno) }
        _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: socket.utf8) }
        let isBound = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) == 0
            }
        }
        guard isBound, chmod(socket, 0o600) == 0, Darwin.listen(fd, 8) == 0 else {
            let error = errno
            close(fd)
            throw FolderError.system(error)
        }
        return fd
    }

    func deleteSocket() { unlink(socket) }
}
