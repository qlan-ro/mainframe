// swift-tools-version: 6.0
import Foundation
import PackageDescription

// Only scripts/build-app.sh --development sets this. It must never be set for a release.
let acceptsAnyDaemon = ProcessInfo.processInfo.environment["HELPER_BUILD_ACCEPTS_ANY_DAEMON"] == "1"

let package = Package(
    name: "computer-use-helper",
    platforms: [.macOS(.v15)],
    targets: [
        .target(name: "HelperCore"),
        .target(name: "HelperMac", dependencies: ["HelperCore"]),
        .target(name: "HelperUI", dependencies: ["HelperCore", "HelperMac"]),
        .executableTarget(
            name: "ComputerHelper",
            dependencies: ["HelperCore", "HelperMac", "HelperUI"],
            swiftSettings: acceptsAnyDaemon ? [.define("DEVELOPMENT_ACCEPTS_ANY_DAEMON")] : []
        ),
        .target(name: "HelperFakes", dependencies: ["HelperCore"]),
        .executableTarget(name: "FakeHelperServer", dependencies: ["HelperCore", "HelperFakes"]),
        .executableTarget(name: "RenderPanels", dependencies: ["HelperCore", "HelperUI"]),
        .executableTarget(name: "MeasureSpeed", dependencies: ["HelperCore"]),
        .testTarget(name: "HelperCoreTests", dependencies: ["HelperCore", "HelperFakes"]),
        .testTarget(name: "HelperMacTests", dependencies: ["HelperCore", "HelperMac"]),
        .testTarget(name: "HelperUITests", dependencies: ["HelperCore", "HelperMac", "HelperUI"]),
    ]
)
