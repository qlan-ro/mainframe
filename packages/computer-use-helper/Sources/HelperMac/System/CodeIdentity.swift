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
    /// The team that signed it, checked against its certificate, or Apple.
    var developer: String?
    /// Without a developer it could be signed by anybody under the same name, so there only the same
    /// code is the same app.
    var identity: String? {
        let texts = hashes.map { $0.map { String(format: "%02x", $0) }.joined() }
        return developer ?? (texts.isEmpty ? nil : "code:" + texts.sorted().joined(separator: ","))
    }

    init(path: String) {
        let slices = Self.slices(of: path).map { (code: $0, info: Self.info(of: $0, kSecCSSigningInformation)) }
        bundleIds = Set(slices.flatMap { Self.bundleIds(in: $0.info) })
        hashes = Set(slices.compactMap { $0.info[kSecCodeInfoUnique] as? Data })
        signer = Self.shared(slices.map { Self.signer(of: $0.code, $0.info) })
        developer = Self.shared(slices.map { Self.developer(of: $0.code) })
    }

    /// Whether code with these IDs, signed by `developer`, is this app in another version. The app's
    /// designated requirement can't tell: its author writes it, and Chrome's allows Chrome Beta too.
    func isOtherVersion(_ developer: String?, _ bundleIds: Set<String>) -> Bool {
        developer != nil && developer == self.developer && bundleIds == self.bundleIds
    }

    /// The code a process runs. `nil` when it isn't signed or no longer matches the file it came from.
    static func running(_ pid: pid_t) -> RunningCode? {
        var code: SecCode?
        var file: SecStaticCode?
        let attributes = [kSecGuestAttributePid: pid] as CFDictionary
        guard SecCodeCopyGuestWithAttributes(nil, attributes, [], &code) == errSecSuccess, let code,
            SecCodeCheckValidity(code, [], nil) == errSecSuccess,
            SecCodeCopyStaticCode(code, [], &file) == errSecSuccess, let file
        else { return nil }
        return RunningCode(code: file, info: info(of: file))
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

    fileprivate static func bundleIds(in info: [CFString: Any]) -> Set<String> {
        let plist = info[kSecCodeInfoPList] as? [String: Any]
        let ids = [info[kSecCodeInfoIdentifier] as? String, plist?["CFBundleIdentifier"] as? String]
        return Set(ids.compactMap(\.self))
    }

    /// What holds for every slice.
    private static func shared(_ values: [String?]) -> String? {
        let all = Set(values)
        return all.count == 1 ? all.first ?? nil : nil
    }

    fileprivate static func developer(of code: SecStaticCode) -> String? {
        if fits(code, "anchor apple") { return "apple" }
        guard let team = info(of: code, kSecCSSigningInformation)[kSecCodeInfoTeamIdentifier] as? String,
            team.unicodeScalars.allSatisfy(CharacterSet.alphanumerics.contains),
            fits(code, "anchor apple generic and (certificate leaf[subject.OU] = \"\(team)\" or \(appStore))")
        else { return nil }
        return "team:" + team
    }

    /// There Apple signs, and vouches for the team.
    private static let appStore = "certificate leaf[field.1.2.840.113635.100.6.1.9]"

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

/// Its signature is valid and fits what the process runs.
struct RunningCode {
    fileprivate let code: SecStaticCode
    fileprivate let info: [CFString: Any]

    var hash: Data? { info[kSecCodeInfoUnique] as? Data }
    var bundleIds: Set<String> { CodeIdentity.bundleIds(in: info) }
    /// Reads all of the code, so only asked for when the hash doesn't settle it.
    var developer: String? { CodeIdentity.developer(of: code) }
    /// Where it runs from. Chrome runs from a copy, to outlast its own updates.
    var bundle: Bundle? {
        var url: CFURL?
        SecCodeCopyPath(code, [], &url)
        return (url as URL?).flatMap(Bundle.init(url:))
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
