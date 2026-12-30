import AppKit
import HelperCore
import SwiftUI

/// A menu bar item and a small panel, both with Stop. Either also works for a click that isn't
/// from hardware: stopping is always safe.
public final class MacSign: NSObject, Sign {
    private var item: NSStatusItem?
    private var panel: NSPanel?
    private var stop: (@MainActor () -> Void)?

    override public init() {}

    public func show(_ question: Question, stop: @escaping @MainActor () -> Void) {
        hide()
        self.stop = stop
        item = makeItem(question)
        panel = makePanel(question)
        panel?.orderFrontRegardless()
    }

    public func hide() {
        item.map(NSStatusBar.system.removeStatusItem)
        item = nil
        panel?.orderOut(nil)
        panel = nil
        stop = nil
    }

    private func makeItem(_ question: Question) -> NSStatusItem {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let description = "Computer Use: an agent is using \(question.app.name.plain(40))"
        item.button?.image = NSImage(systemSymbolName: "cursorarrow.click.2", accessibilityDescription: description)
        item.button?.toolTip = description
        let menu = NSMenu()
        menu.addItem(withTitle: "Agent is using \(question.app.name.plain(40))", action: nil, keyEquivalent: "")
        menu.addItem(withTitle: "Session: \(question.chatTitle.quoted(60))", action: nil, keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "Stop", action: #selector(stopPressed), keyEquivalent: "").target = self
        item.menu = menu
        return item
    }

    private func makePanel(_ question: Question) -> NSPanel {
        let view = SignView(question: question, icon: question.app.icon) { [weak self] in self?.stopPressed() }
        let hosting = FirstClickView(rootView: view)
        let panel = NSPanel(
            contentRect: CGRect(origin: .zero, size: hosting.fittingSize), styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered, defer: true)
        panel.contentView = hosting
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.hidesOnDeactivate = false
        panel.isMovableByWindowBackground = true
        panel.level = .statusBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        if let screen = NSScreen.main?.visibleFrame {
            panel.setFrameOrigin(CGPoint(x: screen.midX - panel.frame.width / 2, y: screen.maxY - panel.frame.height - 8))
        }
        return panel
    }

    @objc private func stopPressed() { stop?() }
}

private final class FirstClickView<Content: View>: NSHostingView<Content> {
    override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
}
