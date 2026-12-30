import Foundation

let usage = """
    usage: MeasureSpeed <data folder> <bundle ID> [--runs 20] [--press LABEL] [--text LABEL] [--key KEY] [--scroll LABEL]

    Times a running development helper as its daemon would, and prints the median and the 95th percentile.
    Run it in a virtual machine: it needs the person's approval in the panel, then works in the app.
    """

@discardableResult func measure(_ name: String, _ runs: Int, _ run: (Int) throws -> Sample) throws -> Int {
    // The first one opens connections and wakes the app up.
    _ = try run(0)
    let samples = try (1...runs).map {
        // No model answers sooner, and the app has come to rest by then.
        usleep(300_000)
        return try run($0)
    }
    func at(_ part: Double, _ value: (Sample) -> Double) -> Int {
        Int(samples.map(value).sorted()[Int((Double(runs - 1) * part).rounded())].rounded())
    }
    let columns: [Any] = [
        at(0.5, \.ms), at(0.95, \.ms), at(0.5) { Double($0.textBytes) },
        at(0.5) { Double($0.elements) }, samples[runs / 2].imageSize, "\(samples.filter(\.isDone).count)/\(runs)",
    ]
    print(([name.padding(toLength: 22, withPad: " ", startingAt: 0)] + columns.map { "\($0)" }).joined(separator: "\t"))
    return at(0.5, \.ms)
}

func run() throws {
    var arguments = Array(CommandLine.arguments.dropFirst())
    guard arguments.count >= 2, arguments.count.isMultiple(of: 2) else { throw Failure(description: usage) }
    let (folder, app) = (arguments.removeFirst(), arguments.removeFirst())
    let pairs = stride(from: 0, to: arguments.count, by: 2).map { (arguments[$0], arguments[$0 + 1]) }
    let options = Dictionary(pairs, uniquingKeysWith: { $1 })
    let runs = max(1, options["--runs"].flatMap { Int($0) } ?? 20)

    let client = try Client(dataFolder: folder)
    print("Waiting for the approval of \(app).")
    try client.request(app)
    let window = Window(client)
    print(["what".padding(toLength: 22, withPad: " ", startingAt: 0), "p50 ms", "p95 ms", "bytes", "elements", "image", "done"].joined(separator: "\t"))
    try measure("look", runs) { _ in try window.look() }
    try measure("look with image", runs) { _ in try window.look(image: true) }
    if let label = options["--press"] {
        func press() throws -> Message { ["kind": "press", "target": ["element": try window.element(label)]] }
        let one = try measure("press and see", runs) { _ in try window.act([press()]) }
        let five = try measure("5 presses and see", runs) { _ in try window.act(Array(repeating: press(), count: 5)) }
        print("Each further press with its check takes \((five - one) / 4) ms.")
    }
    if let label = options["--text"] {
        try measure("set text and see", runs) {
            try window.act([["kind": "setText", "element": try window.element(label), "text": "Text number \($0)"]])
        }
    }
    if let key = options["--key"] {
        try measure("key and see", runs) { _ in try window.act([["kind": "key", "key": key]]) }
    }
    if let label = options["--scroll"] {
        try measure("scroll and see", runs) {
            let distance = $0.isMultiple(of: 2) ? 200 : -200
            return try window.act([["kind": "scroll", "target": ["element": try window.element(label)], "dy": distance]])
        }
    }
}

setvbuf(stdout, nil, _IOLBF, 0)
do { try run() } catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
