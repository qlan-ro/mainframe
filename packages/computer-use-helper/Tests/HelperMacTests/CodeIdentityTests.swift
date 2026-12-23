import AppKit
import Testing

@testable import HelperCore
@testable import HelperMac

/// With small apps built here. The ones that run show nothing.
final class CodeIdentityTests {
    private let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    private var running: [Process] = []
    private var app: URL { folder.appending(path: "Shop.app") }
    private var executable: URL { app.appending(path: "Contents/MacOS/Shop") }

    init() throws { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }

    deinit {
        for process in running { process.terminate() }
        try? FileManager.default.removeItem(at: folder)
    }

    @Test func everySliceCountsWithoutATeam() throws {
        try build(["arm64", "x86_64"])
        let first = try describe()
        #expect(first.fileHashes == [try hash("arm64"), try hash("x86_64")])
        #expect(first.identity?.hasPrefix("code:") == true && first.signer == nil && first.codeHash == nil)

        for other in ["arm64", "x86_64"] {
            try replace(other, in: executable)
            let changed = try describe()
            #expect(changed.identity != first.identity && !changed.isSameCode(as: first), "\(other)")
            try build(["arm64", "x86_64"])
            #expect(try describe() == first)
        }
    }

    @Test func aSliceSomebodyElseSignedTakesTheSignerAway() throws {
        let copy = folder.appending(path: "true")
        try FileManager.default.copyItem(at: URL(filePath: "/usr/bin/true"), to: copy)
        let apple = CodeIdentity(path: copy.path)
        #expect(apple.identity == "apple" && apple.signer == "Apple")
        #if arch(arm64)
            try replace("x86_64", in: copy)
        #else
            try replace("arm64e", in: copy)
        #endif
        let mixed = CodeIdentity(path: copy.path)
        #expect(mixed.identity?.hasPrefix("code:") == true && mixed.signer == nil)
        #expect(mixed.hashes.count == apple.hashes.count && mixed.hashes != apple.hashes)
    }

    #if arch(arm64)
        /// By path alone, macOS reads the arm64e slice here.
        @Test func anAppIsTheOneInItsFileWhicheverSliceRuns() throws {
            try build(["arm64", "arm64e"])
            let closed = try describe()
            let opened = try describe(try run("arm64"))
            #expect(opened.codeHash == (try hash("arm64")))
            #expect(opened.isSameCode(as: closed) && opened.identity == closed.identity)
        }
    #endif

    @Test func otherCodeIsNotTheAppAlsoWhenTheFileIsBackInPlace() throws {
        try build(["arm64", "x86_64"])
        let approved = try describe()
        let original = folder.appending(path: "original")
        let other = folder.appending(path: "other")
        try compile(["arm64", "x86_64"], 2, to: other)
        try sign(other)
        try FileManager.default.moveItem(at: executable, to: original)
        try FileManager.default.moveItem(at: other, to: executable)
        let process = try run()
        try FileManager.default.moveItem(at: executable, to: other)
        try FileManager.default.moveItem(at: original, to: executable)

        let opened = try describe(process)
        #expect(opened.path == approved.path && opened.fileHashes == approved.fileHashes)
        #expect(opened.codeHash != nil && !opened.isSameCode(as: approved))
    }

    @Test func aRunningAppleAppIsTheOneInItsFile() throws {
        let finder = try #require(NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder").first)
        let url = try #require(finder.bundleURL)
        let opened = try describe(ProcessName(pid: finder.processIdentifier, startedAt: 0), at: url)
        #expect(opened.isSameCode(as: try describe(at: url)) && opened.identity == "apple")
    }

    // MARK: The app

    private func build(_ slices: [String]) throws {
        try FileManager.default.createDirectory(
            at: executable.deletingLastPathComponent(), withIntermediateDirectories: true)
        let info = ["CFBundleIdentifier": "com.example.Shop", "CFBundleExecutable": "Shop"]
        try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
            .write(to: app.appending(path: "Contents/Info.plist"))
        try compile(slices, 1, to: executable)
        try sign(app)
    }

    private func compile(_ slices: [String], _ version: Int, to file: URL) throws {
        let source = folder.appending(path: "shop.c")
        try "#include <unistd.h>\nint main(void) { write(1, \"x\", 1); pause(); return \(version); }\n"
            .write(to: source, atomically: true, encoding: .utf8)
        try? FileManager.default.removeItem(at: file)
        try tool("clang", args: slices.flatMap { ["-arch", $0] } + [source.path, "-o", file.path])
    }

    private func sign(_ file: URL) throws {
        try tool("codesign", "--force", "--sign", "-", "--identifier", "com.example.Shop", file.path)
    }

    /// Puts other code, signed ad hoc, in the place of one slice and leaves the rest as it is.
    private func replace(_ slice: String, in file: URL) throws {
        let other = folder.appending(path: "slice")
        try compile([slice], 3, to: other)
        try sign(other)
        let mixed = folder.appending(path: "mixed")
        try tool("lipo", file.path, "-replace", slice, other.path, "-output", mixed.path)
        _ = try FileManager.default.replaceItemAt(file, withItemAt: mixed)
    }

    private func run(_ slice: String? = nil) throws -> ProcessName {
        let process = Process()
        process.executableURL = slice == nil ? executable : URL(filePath: "/usr/bin/arch")
        process.arguments = slice.map { ["-" + $0, executable.path] } ?? []
        let output = Pipe()
        process.standardOutput = output
        try process.run()
        running.append(process)
        // It says so once it runs. Moved away earlier, it wouldn't start.
        try #require(output.fileHandleForReading.readData(ofLength: 1).count == 1)
        let pid = process.processIdentifier
        return ProcessName(pid: pid, startedAt: try #require(pid.startedAt))
    }

    private func describe(_ process: ProcessName? = nil, at url: URL? = nil) throws -> MacApp {
        guard case .app(let found) = MacApps.describe(url ?? app, process: process, webApps: []) else {
            throw CocoaError(.fileReadUnknown)
        }
        return found
    }

    /// As `codesign` tells it.
    private func hash(_ slice: String) throws -> Data {
        let text = try tool("codesign", "--display", "-vvv", "--arch", slice, app.path)
        let hex = Array(try #require(text.firstMatch(of: /\nCDHash=([0-9a-f]{40})\n/)?.1))
        return Data(stride(from: 0, to: hex.count, by: 2).compactMap { UInt8(String(hex[$0...($0 + 1)]), radix: 16) })
    }

    @discardableResult private func tool(_ name: String, _ args: String...) throws -> String {
        try tool(name, args: args)
    }

    @discardableResult private func tool(_ name: String, args: [String]) throws -> String {
        let process = Process()
        let output = Pipe()
        process.executableURL = URL(filePath: "/usr/bin/" + name)
        process.arguments = args
        process.standardError = output
        process.standardOutput = output
        try process.run()
        let text = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        process.waitUntilExit()
        try #require(process.terminationStatus == 0, "\(name): \(text)")
        return text
    }
}
