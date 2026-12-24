// Draws the helper's views into PNG files without showing them: RenderPanels <folder>
import AppKit
import HelperUI

guard CommandLine.arguments.count == 2 else { fatalError("needs a folder") }
let folder = URL(filePath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
_ = NSApplication.shared
NSApp.appearance = NSAppearance(named: .aqua)

for (name, view) in Rendering.views() {
    let size = view.fittingSize
    let window = view.window ?? NSWindow(contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: false)
    window.appearance = NSApp.appearance
    if window.contentView !== view { window.contentView = view }
    window.setContentSize(size)
    view.layoutSubtreeIfNeeded()
    let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: Int(size.width * 2), pixelsHigh: Int(size.height * 2), bitsPerSample: 8,
        samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
    guard let bitmap else { fatalError("no bitmap") }
    bitmap.size = size
    if let context = NSGraphicsContext(bitmapImageRep: bitmap) {
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        NSColor.windowBackgroundColor.setFill()
        CGRect(origin: .zero, size: size).fill()
        NSGraphicsContext.restoreGraphicsState()
    }
    view.cacheDisplay(in: view.bounds, to: bitmap)
    try bitmap.representation(using: .png, properties: [:])?.write(to: folder.appending(path: "\(name).png"))
    print(name, Int(size.width), Int(size.height))
}
