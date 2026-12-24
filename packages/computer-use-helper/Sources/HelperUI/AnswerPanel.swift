import AppKit
import HelperMac
import SwiftUI

/// A panel only the person can answer. It handles every mouse and keyboard event itself, drops
/// those that aren't from hardware, and gives its buttons no action. So there is nothing a posted
/// event or an accessibility action could set off. It takes no answer but a no while another
/// program's window lies over it.
final class AnswerPanel: NSPanel {
    /// A panel that comes up under the pointer must not take the click meant for something else.
    static let settling = 0.6

    private static let escape: UInt16 = 53

    enum Place { case center, corner }

    private let isHardware: (NSEvent) -> Bool
    /// The name of the app with a window over this one.
    private let coveredBy: (NSWindow) -> String?
    private let notice = NSTextField(wrappingLabelWithString: "")
    private var watch: Timer?
    let buttons: [AnswerButton]
    private var shownAt: TimeInterval?
    /// Where the button went down.
    private var tracked: AnswerButton?
    var onEscape: () -> Void = {}

    init(
        _ content: some View, options: [AnswerButton] = [], buttons: [AnswerButton],
        isHardware: @escaping (NSEvent) -> Bool = { Hardware.made($0.cgEvent) },
        coveredBy: @escaping (NSWindow) -> String? = { PanelCover.name(over: $0.windowNumber) }
    ) {
        self.isHardware = isHardware
        self.coveredBy = coveredBy
        self.buttons = options + buttons
        super.init(
            contentRect: .zero, styleMask: [.titled, .fullSizeContentView, .nonactivatingPanel], backing: .buffered,
            defer: false)
        titlebarAppearsTransparent = true
        titleVisibility = .hidden
        isReleasedWhenClosed = false
        hidesOnDeactivate = false
        level = .modalPanel
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        let body = Self.stack(NSHostingView(rootView: content), options, notice, buttons)
        contentView = body
        notice.isHidden = true
        notice.textColor = .systemRed
        setContentSize(body.fittingSize)
    }

    private static func stack(
        _ content: NSView, _ options: [AnswerButton], _ notice: NSView, _ buttons: [AnswerButton]
    ) -> NSView {
        // One below the other, as macOS lays out its own longer answers.
        let column = NSStackView(views: buttons)
        column.orientation = .vertical
        column.spacing = 8
        for button in buttons { button.widthAnchor.constraint(equalTo: column.widthAnchor).isActive = true }
        let all = NSStackView(views: [content] + options + [notice, column])
        all.orientation = .vertical
        all.alignment = .leading
        all.spacing = 16
        all.edgeInsets = NSEdgeInsets(top: 20, left: 20, bottom: 20, right: 20)
        for view in [notice, column] { view.widthAnchor.constraint(equalTo: content.widthAnchor).isActive = true }
        return all
    }

    override var canBecomeKey: Bool { true }

    /// Not key at first: what the person is typing elsewhere goes on arriving there.
    func show(at place: Place = .center) {
        center()
        if place == .corner, let free = screen?.visibleFrame {
            setFrameTopLeftPoint(NSPoint(x: free.maxX - frame.width - 16, y: free.maxY - 16))
        }
        orderFrontRegardless()
        settle()
        watch = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { _ = self?.isCovered(at: ProcessInfo.processInfo.systemUptime) }
        }
    }

    override func orderOut(_ sender: Any?) {
        watch?.invalidate()
        super.orderOut(sender)
    }

    /// Afterwards the panel has to stay clear for as long as a new one.
    private func isCovered(at now: TimeInterval) -> Bool {
        let app = coveredBy(self)
        say(app.map { "\($0.quoted(40)) has a window over this panel. Close it to answer here." })
        guard app != nil else { return false }
        tracked?.highlight(false)
        tracked = nil
        settle(at: now)
        return true
    }

    func say(_ text: String?) {
        guard notice.stringValue != text ?? "" else { return }
        notice.stringValue = text ?? ""
        notice.isHidden = text == nil
        let top = frame.maxY
        setContentSize(contentView?.fittingSize ?? frame.size)
        setFrameOrigin(NSPoint(x: frame.minX, y: top - frame.height))
    }

    func settle(at now: TimeInterval = ProcessInfo.processInfo.systemUptime) { shownAt = now }

    override func sendEvent(_ event: NSEvent) {
        switch event.type {
        case .leftMouseDown, .leftMouseDragged, .leftMouseUp:
            if isFromPerson(event), !track(event) { super.sendEvent(event) }
        case .keyDown:
            guard isFromPerson(event, mayBeCovered: event.keyCode == Self.escape) else { return }
            press(event)
        case .keyUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp: break
        default: super.sendEvent(event)
        }
    }

    private func isFromPerson(_ event: NSEvent, mayBeCovered: Bool = false) -> Bool {
        if !mayBeCovered, isCovered(at: event.timestamp) { return false }
        guard let shownAt else { return false }
        return event.timestamp > shownAt + Self.settling && isHardware(event)
    }

    /// Whether the event was about a button.
    private func track(_ event: NSEvent) -> Bool {
        let hit = buttons.first { $0.bounds.contains($0.convert(event.locationInWindow, from: nil)) }
        if event.type == .leftMouseDown { tracked = hit }
        guard let tracked else { return false }
        tracked.highlight(event.type != .leftMouseUp && hit === tracked)
        if event.type == .leftMouseUp {
            self.tracked = nil
            if hit === tracked { tracked.answer() }
        }
        return true
    }

    private func press(_ event: NSEvent) {
        let focused = buttons.firstIndex { $0 === firstResponder }
        switch event.keyCode {
        case Self.escape: onEscape()
        case 49: focused.map { buttons[$0].answer() }
        case 48:
            let step = event.modifierFlags.contains(.shift) ? -1 : 1
            let next = focused.map { ($0 + step + buttons.count) % buttons.count } ?? 0
            if buttons.indices.contains(next) { makeFirstResponder(buttons[next]) }
        default: break
        }
    }
}

/// Looks like a push button or a checkbox. What it does, `AnswerPanel` decides.
final class AnswerButton: NSButton {
    private(set) var answer: () -> Void = {}

    static func push(_ title: String, answer: @escaping () -> Void) -> AnswerButton {
        let button = AnswerButton(title: title, target: nil, action: nil)
        button.controlSize = .large
        button.answer = answer
        return button
    }

    static func checkbox(_ title: String, changed: @escaping (Bool) -> Void) -> AnswerButton {
        let button = AnswerButton(checkboxWithTitle: title, target: nil, action: nil)
        button.answer = { [weak button] in
            guard let button else { return }
            button.state = button.state == .on ? .off : .on
            changed(button.state == .on)
        }
        return button
    }

    override var acceptsFirstResponder: Bool { true }
    override func accessibilityPerformPress() -> Bool { false }
    // Both would switch a checkbox without its answer.
    override func performClick(_: Any?) {}
    override func mouseDown(with _: NSEvent) {}
}
