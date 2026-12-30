import Foundation

public enum FrameError: Error, Equatable {
    case closed
    case timedOut
    case tooLarge(Int)
    case malformed
}

/// A 4-byte big-endian length, then that many bytes of UTF-8 JSON.
public enum Frame {
    public static func encode(_ message: some Encodable, limit: Int = Limits.replyFrame) throws -> Data {
        let body = try JSONEncoder().encode(message)
        guard body.count <= limit else { throw FrameError.tooLarge(body.count) }
        return withUnsafeBytes(of: UInt32(body.count).bigEndian) { Data($0) } + body
    }

    /// `read` returns exactly as many bytes as asked for, or throws.
    public static func decode<Message: Decodable>(
        _: Message.Type, limit: Int = Limits.requestFrame, read: (Int) throws -> Data
    ) throws -> Message {
        let length = try read(4).reduce(0) { $0 << 8 | Int($1) }
        guard length <= limit else { throw FrameError.tooLarge(length) }
        let body = try read(length)
        do {
            return try JSONDecoder().decode(Message.self, from: body)
        } catch {
            // The decoder's own error quotes what it couldn't read.
            throw FrameError.malformed
        }
    }
}
