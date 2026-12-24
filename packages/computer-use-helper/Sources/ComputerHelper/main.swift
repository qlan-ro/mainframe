import AppKit
import HelperCore

func quit(_ reason: String) -> Never {
    FileHandle.standardError.write(Data("Mainframe Computer Use: \(reason)\n".utf8))
    exit(1)
}

#if DEVELOPMENT_ACCEPTS_ANY_DAEMON
    guard Bundle.main.bundleIdentifier?.hasSuffix(".dev") == true else {
        quit("a build that accepts any daemon must have the development bundle ID")
    }
#endif

guard let arguments = Arguments(CommandLine.arguments) else {
    quit("needs --data-dir <folder> and --app-pid <process ID>")
}
do {
    let folder = try DataFolder(in: arguments.dataFolder)
    try folder.takeLock()
    let helper = HelperApp(arguments, folder)
    NSApplication.shared.delegate = helper
    NSApplication.shared.setActivationPolicy(.accessory)
    NSApplication.shared.run()
} catch {
    quit("can't use the data folder: \(error)")
}
