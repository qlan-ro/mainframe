import Foundation
import MachO.dyld.utils
import Security

/// Who signed an app's file, and which code it holds.
struct CodeIdentity: Equatable {
    /// Every ID the app claims: in its signatures and in its Info.plist.
    var bundleIds: Set<String> = []
    var signer: String?
    /// One for each slice, because macOS picks the one that runs.
    var hashes: Set<Data> = []
    /// The team that signed it, checked against its certificate, or Apple. Anything else could be
    /// signed by anybody under the same name, so there only the same code is the same app.
    var identity: String?

    init(path: String) {
        let slices = Self.slices(of: path).map { (code: $0, info: Self.info(of: $0, kSecCSSigningInformation)) }
        bundleIds = Set(slices.flatMap { Self.bundleIds(in: $0.info) })
        hashes = Set(slices.compactMap { $0.info[kSecCodeInfoUnique] as? Data })
        signer = Self.shared(slices.map { Self.signer(of: $0.code, $0.info) })
        guard !hashes.isEmpty else { return }
        let texts = hashes.map { $0.map { String(format: "%02x", $0) }.joined() }
        identity = Self.shared(slices.map { Self.developer(of: $0.code, $0.info) })
            ?? "code:" + texts.sorted().joined(separator: ",")
    }

    /// The code a process runs. Without a hash when it no longer matches the file it came from.
    static func running(_ pid: pid_t) -> (hash: Data?, bundleIds: Set<String>) {
        var code: SecCode?
        var file: SecStaticCode?
        let attributes = [kSecGuestAttributePid: pid] as CFDictionary
        guard SecCodeCopyGuestWithAttributes(nil, attributes, [], &code) == errSecSuccess, let code,
            SecCodeCheckValidity(code, [], nil) == errSecSuccess,
            SecCodeCopyStaticCode(code, [], &file) == errSecSuccess, let file
        else { return (nil, []) }
        let info = info(of: file)
        return (info[kSecCodeInfoUnique] as? Data, bundleIds(in: info))
    }

    /// Each by its offset: by path alone, macOS reads only the slice it would pick itself.
    private static func slices(of path: String) -> [SecStaticCode] {
        let url = URL(filePath: path) as CFURL
        var whole: SecStaticCode?
        guard SecStaticCodeCreateWithPath(url, [], &whole) == errSecSuccess, let whole,
            let executable = info(of: whole)[kSecCodeInfoMainExecutable] as? URL
        else { return [] }
        var offsets: [UInt64] = []
        let result = macho_for_each_slice(executable.path) { _, offset, _, _ in offsets.append(offset) }
        // A script has no slices.
        if result == EFTYPE { return [whole] }
        let slices = offsets.compactMap { offset in
            var slice: SecStaticCode?
            let attributes = [kSecCodeAttributeUniversalFileOffset: offset] as CFDictionary
            SecStaticCodeCreateWithPathAndAttributes(url, [], attributes, &slice)
            return slice
        }
        // One that can't be read could be anybody's.
        return result == 0 && slices.count == offsets.count ? slices : []
    }

    private static func info(of code: SecStaticCode, _ flags: UInt32 = 0) -> [CFString: Any] {
        var info: CFDictionary?
        SecCodeCopySigningInformation(code, SecCSFlags(rawValue: flags), &info)
        return info as? [CFString: Any] ?? [:]
    }

    private static func bundleIds(in info: [CFString: Any]) -> Set<String> {
        let plist = info[kSecCodeInfoPList] as? [String: Any]
        let ids = [info[kSecCodeInfoIdentifier] as? String, plist?["CFBundleIdentifier"] as? String]
        return Set(ids.compactMap(\.self))
    }

    /// What holds for every slice.
    private static func shared(_ values: [String?]) -> String? {
        let all = Set(values)
        return all.count == 1 ? all.first ?? nil : nil
    }

    private static func developer(of code: SecStaticCode, _ info: [CFString: Any]) -> String? {
        if fits(code, "anchor apple") { return "apple" }
        guard let team = info[kSecCodeInfoTeamIdentifier] as? String,
            team.unicodeScalars.allSatisfy(CharacterSet.alphanumerics.contains),
            fits(code, "anchor apple generic and certificate leaf[subject.OU] = \"\(team)\"")
        else { return nil }
        return "team:" + team
    }

    /// Without the resources, which would take seconds for a large app.
    private static func fits(_ code: SecStaticCode, _ text: String) -> Bool {
        var requirement: SecRequirement?
        SecRequirementCreateWithString(text as CFString, [], &requirement)
        let flags = SecCSFlags(rawValue: kSecCSDoNotValidateResources)
        return requirement != nil && SecStaticCodeCheckValidity(code, flags, requirement) == errSecSuccess
    }

    private static func signer(of code: SecStaticCode, _ info: [CFString: Any]) -> String? {
        guard fits(code, "anchor apple generic"),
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
