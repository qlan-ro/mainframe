import AppKit
import HelperCore
import HelperMac
import SwiftUI

/// Where the person gives the two macOS permissions. macOS asks only after a button here.
@MainActor public final class SetupWindow {
    private var window: NSWindow?
    private var shown: [Permission] = []

    public init() {}

    public func show(_ missing: [Permission]) {
        let window = window ?? make()
        self.window = window
        fill(window, missing)
        window.center()
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }

    public func update(_ missing: [Permission]) {
        if let window, window.isVisible, missing != shown { fill(window, missing) }
    }

    private func make() -> NSWindow {
        let window = NSWindow(contentRect: .zero, styleMask: [.titled, .closable], backing: .buffered, defer: true)
        window.title = "Mainframe Computer Use"
        window.isReleasedWhenClosed = false
        return window
    }

    private func fill(_ window: NSWindow, _ missing: [Permission]) {
        shown = missing
        let view = NSHostingView(rootView: SetupView(missing: missing, ask: MacPermissions.ask))
        window.contentView = view
        window.setContentSize(view.fittingSize)
    }
}
