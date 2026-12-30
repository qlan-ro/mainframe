import ApplicationServices
import Foundation

/// What the app itself says about its changes, so nobody has to wait or look to find out.
final class Signals: @unchecked Sendable {
    /// These say that something in the app is different now. A pressed button that only gets the focus
    /// causes none of them.
    private static let effects = [
        kAXValueChangedNotification, kAXTitleChangedNotification, kAXWindowCreatedNotification,
        kAXSheetCreatedNotification, kAXMenuOpenedNotification, kAXMenuClosedNotification,
        kAXSelectedRowsChangedNotification, kAXSelectedChildrenChangedNotification, kAXRowCountChangedNotification,
        kAXRowExpandedNotification, kAXRowCollapsedNotification, "AXLoadComplete", "AXLiveRegionChanged",
        "AXExpandedChanged",
    ]
    /// And these only that it is still busy.
    private static let others = [
        kAXFocusedUIElementChangedNotification, kAXFocusedWindowChangedNotification, kAXMainWindowChangedNotification,
        kAXSelectedTextChangedNotification, kAXLayoutChangedNotification, kAXCreatedNotification,
        kAXUIElementDestroyedNotification, kAXWindowMovedNotification, kAXWindowResizedNotification,
    ]

    private struct Heard {
        let name: String
        let element: Element
        let at: DispatchTime
    }

    private let lock = NSLock()
    private var observer: AXObserver?
    private var heard: [Heard] = []
    private var count = 0
    private var lastAt = DispatchTime.now()
    private var focusAt = DispatchTime.now()
    /// What changes by itself: a clock, a progress bar.
    private var restless: Set<Element> = []

    init(of app: Element, pid: pid_t) {
        let hear: AXObserverCallback = { _, element, name, me in
            guard let me else { return }
            Unmanaged<Signals>.fromOpaque(me).takeUnretainedValue().hear(name as String, Element(ref: element))
        }
        guard AXObserverCreate(pid, hear, &observer) == .success, let observer else { return }
        let me = Unmanaged.passUnretained(self).toOpaque()
        for name in Self.effects + Self.others { AXObserverAddNotification(observer, app.ref, name as CFString, me) }
        CFRunLoopAddSource(Listener.shared.loop, AXObserverGetRunLoopSource(observer), .commonModes)
    }

    /// Nothing may come in for one that is gone.
    func stop() {
        guard let observer else { return }
        let source = AXObserverGetRunLoopSource(observer)
        Listener.shared.wait { CFRunLoopRemoveSource(CFRunLoopGetCurrent(), source, .commonModes) }
        self.observer = nil
    }

    func hear(_ name: String, _ element: Element) {
        lock.withLock {
            let now = DispatchTime.now()
            if name == kAXFocusedUIElementChangedNotification { focusAt = now }
            guard !restless.contains(element) else { return }
            count += 1
            lastAt = now
            heard.append(Heard(name: name, element: element, at: now))
            if heard.count > 500 { heard.removeFirst(250) }
        }
    }

    /// Goes up with everything heard.
    var mark: Int { lock.withLock { count } }
    var last: DispatchTime { lock.withLock { lastAt } }
    var lastFocus: DispatchTime { lock.withLock { focusAt } }

    /// What the app said since `time` to be different now.
    func changed(since time: DispatchTime) -> [Element] {
        lock.withLock { heard.filter { $0.at > time && Self.effects.contains($0.name) }.map(\.element) }
    }

    /// Nobody acted since `time`, so what was heard since then changes by itself.
    func ignoreChanges(since time: DispatchTime) {
        lock.withLock {
            restless.formUnion(heard.filter { $0.at > time && Self.effects.contains($0.name) }.map(\.element))
            heard.removeAll()
            if restless.count > 500 { restless.removeAll() }
        }
    }
}

/// The one thread that hears from apps.
private final class Listener: @unchecked Sendable {
    static let shared = Listener()
    let loop: CFRunLoop

    private init() {
        nonisolated(unsafe) var found: CFRunLoop?
        let isReady = DispatchSemaphore(value: 0)
        let thread = Thread {
            found = CFRunLoopGetCurrent()
            // Keeps the loop alive while it has nothing to listen to.
            RunLoop.current.add(Port(), forMode: .common)
            isReady.signal()
            while true { CFRunLoopRun() }
        }
        thread.name = "signals"
        thread.qualityOfService = .userInitiated
        thread.start()
        isReady.wait()
        loop = found!
    }

    func wait(_ body: @escaping () -> Void) {
        let isDone = DispatchSemaphore(value: 0)
        CFRunLoopPerformBlock(loop, CFRunLoopMode.commonModes.rawValue) {
            body()
            isDone.signal()
        }
        CFRunLoopWakeUp(loop)
        isDone.wait()
    }
}
