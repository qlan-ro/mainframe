import Darwin

/// `--data-dir <data folder> --app-pid <process ID of the desktop app>`
struct Arguments: Equatable {
    let dataFolder: String
    let desktopApp: pid_t

    init?(_ arguments: [String]) {
        func value(of name: String) -> String? {
            arguments.firstIndex(of: name).flatMap { arguments.indices.contains($0 + 1) ? arguments[$0 + 1] : nil }
        }
        guard let folder = value(of: "--data-dir"), folder.hasPrefix("/"),
            let pid = value(of: "--app-pid").flatMap(pid_t.init), pid > 1
        else { return nil }
        dataFolder = folder
        desktopApp = pid
    }
}
