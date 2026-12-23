import Foundation
import HelperCore
import Security

/// What is kept, in the data protection keychain, in a group only this helper's signature opens. An
/// agent with a shell, and the daemon too, can neither read nor change it. The group comes with the
/// app's provisioning profile; a build without one gets no place, and macOS never asks the person.
public final class KeychainVault: Vault {
    private static let query: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecUseDataProtectionKeychain: true,
        kSecAttrService: "Always allowed apps",
        kSecAttrAccount: "computer-use",
        kSecAttrSynchronizable: false,
    ]

    public init() {}

    public func read() -> Data? {
        var found: CFTypeRef?
        let query = Self.query.merging([kSecReturnData: true]) { $1 } as CFDictionary
        switch SecItemCopyMatching(query, &found) {
        case errSecSuccess: return found as? Data
        case errSecItemNotFound: return Data()
        default: return nil
        }
    }

    public func write(_ data: Data) -> Bool {
        let update = SecItemUpdate(Self.query as CFDictionary, [kSecValueData: data] as CFDictionary)
        guard update == errSecItemNotFound else { return update == errSecSuccess }
        let new: [CFString: Any] = [kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        return SecItemAdd(Self.query.merging(new) { $1 } as CFDictionary, nil) == errSecSuccess
    }
}

/// The same in a file any process of this login can change. Only for development builds, which have
/// no keychain group, and for tests.
public final class FileVault: Vault {
    private let file: URL

    public init(_ file: URL) { self.file = file }

    public func read() -> Data? { (try? Data(contentsOf: file)) ?? Data() }

    public func write(_ data: Data) -> Bool {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        return (try? data.write(to: file, options: .atomic)) != nil
    }
}
