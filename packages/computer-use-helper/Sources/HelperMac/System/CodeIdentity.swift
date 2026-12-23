import Foundation
import Security

/// Who signed an app, and which code it is.
struct CodeIdentity: Equatable {
    /// Every ID the app claims: in its signature and in its Info.plist.
    var bundleIds: Set<String> = []
    var signer: String?
    var codeHash: Data?

    init(path: String) {
        var code: SecStaticCode?
        let url = URL(filePath: path) as CFURL
        guard SecStaticCodeCreateWithPath(url, [], &code) == errSecSuccess, let code else { return }
        read(code)
    }

    init(pid: pid_t) {
        if let code = Self.code(of: pid) { read(code) }
    }

    /// `nil` too when the running code no longer matches the file it came from.
    static func hash(of pid: pid_t) -> Data? {
        var info: CFDictionary?
        guard let code = code(of: pid) else { return nil }
        SecCodeCopySigningInformation(code, [], &info)
        return (info as? [CFString: Any])?[kSecCodeInfoUnique] as? Data
    }

    private static func code(of pid: pid_t) -> SecStaticCode? {
        var code: SecCode?
        var file: SecStaticCode?
        let attributes = [kSecGuestAttributePid: pid] as CFDictionary
        guard SecCodeCopyGuestWithAttributes(nil, attributes, [], &code) == errSecSuccess, let code,
            SecCodeCheckValidity(code, [], nil) == errSecSuccess,
            SecCodeCopyStaticCode(code, [], &file) == errSecSuccess
        else { return nil }
        return file
    }

    private mutating func read(_ code: SecStaticCode) {
        var copy: CFDictionary?
        SecCodeCopySigningInformation(code, SecCSFlags(rawValue: kSecCSSigningInformation), &copy)
        guard let info = copy as? [CFString: Any] else { return }
        let plist = info[kSecCodeInfoPList] as? [String: Any]
        let ids = [info[kSecCodeInfoIdentifier] as? String, plist?["CFBundleIdentifier"] as? String]
        bundleIds = Set(ids.compactMap(\.self))
        codeHash = info[kSecCodeInfoUnique] as? Data
        signer = Self.signer(of: code, info)
    }

    /// Without the resources, which would take seconds for a large app.
    private static func signer(of code: SecStaticCode, _ info: [CFString: Any]) -> String? {
        var apple: SecRequirement?
        SecRequirementCreateWithString("anchor apple generic" as CFString, [], &apple)
        let flags = SecCSFlags(rawValue: kSecCSDoNotValidateResources)
        guard SecStaticCodeCheckValidity(code, flags, apple) == errSecSuccess,
            let certificates = info[kSecCodeInfoCertificates] as? [SecCertificate], let leaf = certificates.first
        else { return nil }
        guard info[kSecCodeInfoTeamIdentifier] is String else { return "Apple" }
        let name = SecCertificateCopySubjectSummary(leaf) as String?
        return name.map { $0.split(separator: ": ", maxSplits: 1).last.map(String.init) ?? $0 }
    }
}

extension pid_t {
    /// Microseconds since 1970. With the ID, it names one process for good.
    var startedAt: UInt64? {
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(self, PROC_PIDTBSDINFO, 0, &info, size) == size else { return nil }
        return info.pbi_start_tvsec * 1_000_000 + info.pbi_start_tvusec
    }

    var executable: String? {
        var buffer = [UInt8](repeating: 0, count: 4 * Int(MAXPATHLEN))
        let length = proc_pidpath(self, &buffer, UInt32(buffer.count))
        return length > 0 ? String(decoding: buffer.prefix(Int(length)), as: UTF8.self) : nil
    }
}
