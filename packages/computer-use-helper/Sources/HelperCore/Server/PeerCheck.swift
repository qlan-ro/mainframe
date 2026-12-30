import Foundation
import Security

/// Whether the process at the other end of the socket may be the daemon.
public protocol PeerCheck: Sendable {
    func accepts(_ socket: Int32) -> Bool
}

func isSameLogin(_ socket: Int32) -> Bool {
    var user = uid_t.max
    var group = gid_t.max
    return getpeereid(socket, &user, &group) == 0 && user == geteuid()
}

/// Accepts Mainframe's daemon only: signed with the Developer ID of the team that signed this
/// helper, and running with the hardened runtime and none of its exceptions that let other code
/// into it.
public struct SameTeamDaemon: PeerCheck {
    static let daemonIdentifier = "mainframe-daemon"
    private static let appleTeamCharacters = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")

    public init() {}

    public func accepts(_ socket: Int32) -> Bool {
        guard let team = Self.ownTeam(), let code = Self.code(behind: socket),
            let requirement = Self.requirement(team: team)
        else { return false }
        return SecCodeCheckValidity(code, [], requirement) == errSecSuccess && Self.isHardened(code)
    }

    static func requirement(team: String) -> SecRequirement? {
        guard !team.isEmpty, team.unicodeScalars.allSatisfy(appleTeamCharacters.contains) else { return nil }
        // The two fields say Developer ID, so a development certificate of the team isn't enough.
        let text = """
            identifier "\(daemonIdentifier)" and anchor apple generic \
            and certificate leaf[subject.OU] = "\(team)" \
            and certificate 1[field.1.2.840.113635.100.6.2.6] exists \
            and certificate leaf[field.1.2.840.113635.100.6.1.13] exists
            """
        var requirement: SecRequirement?
        SecRequirementCreateWithString(text as CFString, [], &requirement)
        return requirement
    }

    private static func ownTeam() -> String? {
        var code: SecCode?
        guard SecCodeCopySelf([], &code) == errSecSuccess, let code else { return nil }
        return signing(of: code)?[kSecCodeInfoTeamIdentifier] as? String
    }

    /// By audit token: a process ID can belong to someone else by the time it is looked up.
    static func code(behind socket: Int32) -> SecCode? {
        var token = audit_token_t()
        var size = socklen_t(MemoryLayout<audit_token_t>.size)
        guard getsockopt(socket, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &size) == 0 else { return nil }
        let data = withUnsafeBytes(of: token) { Data($0) }
        var code: SecCode?
        SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributeAudit: data] as CFDictionary, [], &code)
        return code
    }

    private static func isHardened(_ code: SecCode) -> Bool {
        guard let info = signing(of: code), let flags = info[kSecCodeInfoFlags] as? UInt32 else { return false }
        let entitlements = info[kSecCodeInfoEntitlementsDict] as? [String: Any] ?? [:]
        return SecCodeSignatureFlags(rawValue: flags).contains(.runtime) && isClosed(entitlements)
    }

    /// The release check has the same list (`.github/scripts/check-release-app.mjs`).
    static func isClosed(_ entitlements: [String: Any]) -> Bool {
        let opening = [
            "com.apple.security.get-task-allow", "com.apple.security.cs.allow-dyld-environment-variables",
            "com.apple.security.cs.disable-library-validation",
        ]
        return !opening.contains { entitlements[$0] as? Bool == true }
    }

    private static func signing(of code: SecCode) -> [CFString: Any]? {
        var file: SecStaticCode?
        guard SecCodeCopyStaticCode(code, [], &file) == errSecSuccess, let file else { return nil }
        var info: CFDictionary?
        SecCodeCopySigningInformation(file, SecCSFlags(rawValue: kSecCSSigningInformation), &info)
        return info as? [CFString: Any]
    }
}

/// For builds made to test the helper with an unsigned daemon, and for tests. Any process of this
/// login gets in.
public struct AnyDaemonOfThisLogin: PeerCheck {
    public init() {}

    public func accepts(_: Int32) -> Bool { true }
}
