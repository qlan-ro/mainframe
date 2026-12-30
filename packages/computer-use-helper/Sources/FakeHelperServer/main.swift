// For the tests of the Rust client: it shows nothing and touches nothing. A command is a line on
// standard input, and each is answered with a report. It quits when the input ends.
import Foundation
import HelperCore

guard CommandLine.arguments.count == 2 else { fatalError("needs the data folder") }

@Sendable func say(_ line: String) { FileHandle.standardOutput.write(Data((line + "\n").utf8)) }

let folder = try DataFolder(in: CommandLine.arguments[1])
try folder.takeLock()
let helper = FakeHelper()
let settings = Server.Settings(helperVersion: "fake", peer: AnyDaemonOfThisLogin())
let server = Server(folder: folder, settings: settings, session: helper.session) { exit(3) }
try server.start()
say("listening")

Thread.detachNewThread { [helper, server] in
    while let command = readLine() {
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                helper.run(command)
                say(helper.report)
            }
        }
    }
    server.stop()
    exit(0)
}
dispatchMain()
