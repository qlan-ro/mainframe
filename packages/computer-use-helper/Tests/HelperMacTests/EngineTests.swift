import Carbon.HIToolbox
import CoreGraphics
import Foundation
import Testing

@testable import HelperCore
@testable import HelperMac

struct GeometryTests {
    private let window = ScreenWindow(id: 1, pid: 7, frame: CGRect(x: 100, y: 50, width: 800, height: 600), title: "Orders")

    @Test func theFrontWindowIsFoundByItsFrameAndTitle() {
        let twin = ScreenWindow(id: 2, pid: 7, frame: window.frame, title: "Other")
        let foreign = ScreenWindow(id: 3, pid: 8, frame: window.frame, title: "Orders")
        #expect(WindowFinder.match(window.frame, "Orders", 7, in: [foreign, twin, window]) == window)
        #expect(WindowFinder.match(window.frame.offsetBy(dx: 5, dy: 0), "Orders", 7, in: [window]) == nil)
    }

    @Test func menusSheetsAndPopoversBelongToItAndOtherWindowsDoNot() {
        let menu = ScreenWindow(id: 2, pid: 7, frame: CGRect(x: 850, y: 100, width: 200, height: 300), layer: 101)
        let sheet = ScreenWindow(id: 3, pid: 7, frame: CGRect(x: 300, y: 50, width: 400, height: 200))
        let second = ScreenWindow(id: 4, pid: 7, frame: CGRect(x: 120, y: 80, width: 300, height: 300))
        let foreign = ScreenWindow(id: 5, pid: 8, frame: sheet.frame, layer: 101)
        let behind = ScreenWindow(id: 6, pid: 7, frame: menu.frame, layer: 101)
        let found = WindowFinder.attached(
            to: window, in: [foreign, menu, second, sheet, window, behind], others: [second.frame],
            parts: [sheet.frame, second.frame])
        #expect(found == [sheet, menu])
    }

    @Test func theAppsOtherWindowsProveNothingAndANewOneDoes() {
        let other = ScreenWindow(id: 2, pid: 7, frame: CGRect(x: 0, y: 0, width: 300, height: 300))
        let foreign = ScreenWindow(id: 3, pid: 8, frame: window.frame)
        #expect(ScreenWindow.others(of: 7, than: [window], in: [foreign, other, window]) == [2])
    }

    @Test func aPointHitsWhatIsOnTop() {
        let cover = ScreenWindow(id: 2, pid: 8, frame: CGRect(x: 100, y: 50, width: 50, height: 50))
        let pointer = ScreenWindow(
            id: 3, pid: 9, frame: CGRect(x: 0, y: 0, width: 2_000, height: 2_000), layer: Int(CGWindowLevelForKey(.cursorWindow)))
        #expect(ScreenWindow.top(at: CGPoint(x: 110, y: 60), in: [pointer, cover, window]) == cover)
        #expect(ScreenWindow.top(at: CGPoint(x: 400, y: 60), in: [pointer, cover, window]) == window)
        #expect(ScreenWindow.top(at: CGPoint(x: 1_500, y: 60), in: [pointer, cover, window]) == nil)
    }

    @Test func pixelsOfTheImageAndPointsOfTheScreenMatch() {
        var place = Place(
            app: Element.app(getpid()), pid: 7, window: Element.app(getpid()), windows: [window], title: "", area: window.frame,
            memory: AppMemory(ProcessName(pid: getpid(), startedAt: 0)))
        place.scale = 1.5
        let item = Item(
            element: place.app, axRole: "AXButton", role: "button", label: String(repeating: "é", count: 300), value: nil,
            frame: CGRect(x: 880, y: 60.2, width: 100, height: 20), isEnabled: true, isSecure: false)
        let shown = item.shown(as: "e1", in: place)
        // The right part of the button is outside the window.
        #expect(shown.frame == [1_170, 15, 30, 30])
        #expect(shown.label.unicodeScalars.count == Limits.elementTextCharacters)
    }

    private func item(_ role: String, _ label: String, _ value: String? = nil, pid: pid_t = getpid()) -> Item {
        Item(
            element: Element.app(pid), axRole: "AX" + role, role: role, label: label, value: value, frame: .zero,
            isEnabled: true, isSecure: false)
    }

    @Test func aButtonThatChangedItsWordsIsAnotherOne() {
        #expect(item("button", "Save", "1").isSame(as: item("button", "Save", "2")))
        #expect(!item("button", "Delete all").isSame(as: item("button", "Save")))
        #expect(!item("link", "Save").isSame(as: item("button", "Save")))
    }

    @Test func afterAStopTheFrontIsGivenBackOnce() {
        func requests(_ work: Work) -> Int {
            var count = 0
            FrontSwitch.insist(while: { count < 3 }, work) { count += 1 }
            return count
        }
        let work = Work()
        #expect(requests(work) == 3)
        _ = work.end(.interrupted)
        #expect(requests(work) == 1)
    }

    @Test func anElementKeepsItsNameAndNoneIsUsedTwice() {
        var names = Names()
        #expect(names.name([item("button", "a", pid: 1), item("button", "b", pid: 2)]) == ["e1", "e2"])
        // Another label is still the same element. Another role isn't.
        #expect(names.name([item("button", "c", pid: 2), item("button", "d", pid: 3)]) == ["e2", "e3"])
        #expect(names.name([item("link", "a", pid: 1), item("button", "a", pid: 1)]) == ["e4", "e5"])
    }

    @Test func aTextThatNamesTheFieldBesideItIsLeftOut() {
        let items = [
            item("staticText", "", "Name"), item("textField", "Name"), item("staticText", "", "Not set"),
            item("checkBox", "Gift"), item("staticText", "", "Gift"), item("staticText", "", " "), item("heading", "Gift"),
        ]
        #expect(ElementReader.withoutEchoes(items).map { $0.value ?? $0.label } == ["Name", "Not set", "Gift", "Gift"])
    }

    @Test func onlyWhatTheAppSaysAfterTheActionIsAnEffect() {
        let signals = Signals(of: Element.app(getpid()), pid: getpid())
        defer { signals.stop() }
        let (clock, field) = (Element.app(1), Element.app(2))
        let start = DispatchTime.now()
        signals.hear(kAXValueChangedNotification, clock)
        signals.hear(kAXFocusedUIElementChangedNotification, field)
        #expect(signals.changed(since: start) == [clock] && signals.lastFocus > start)
        // Nobody had acted, so the clock runs by itself.
        signals.ignoreChanges(since: start)
        let acted = DispatchTime.now()
        signals.hear(kAXValueChangedNotification, clock)
        signals.hear(kAXFocusedUIElementChangedNotification, field)
        #expect(signals.changed(since: acted).isEmpty)
        signals.hear(kAXValueChangedNotification, field)
        #expect(signals.changed(since: acted) == [field])
    }

    private func content(_ items: [(Item, isInPage: Bool)]) -> Content {
        items.reduce(into: Content()) { $0.add($1.0, isInPage: $1.isInPage) }
    }

    @Test func aPageIsNewWhenItselfIsAndNotItsTitleOrAddress() {
        let address = item("textField", "Address", "/a", pid: 1)
        let text = item("staticText", "", "Products", pid: 2)
        let old = content([(address, false), (text, true)])
        let titleOnly = content([(item("textField", "Address", "/b", pid: 1), false), (text, true)])
        #expect(!titleOnly.isNews(since: old, afterKey: false))
        #expect(content([(address, false), (item("staticText", "", "Basket", pid: 2), true)]).isNews(since: old, afterKey: false))
        let menu = content([(address, false), (text, true), (item("menuItem", "Copy", pid: 3), false)])
        #expect(menu.isNews(since: old, afterKey: false))
    }

    @Test func aFocusThatLandsIsNewsAfterAKeyAndOneThatIsLostIsNot() {
        func field(_ pid: pid_t, _ isFocused: Bool) -> (Item, isInPage: Bool) {
            var field = item("textField", "", pid: pid)
            field.isFocused = isFocused
            return (field, false)
        }
        let old = content([field(1, true), field(2, false)])
        let moved = content([field(1, false), field(2, true)])
        #expect(moved.isNews(since: old, afterKey: true) && !moved.isNews(since: old, afterKey: false))
        #expect(!content([field(1, false), field(2, false)]).isNews(since: old, afterKey: true))
    }

    @Test func anEmptyLayerOverControlsNeedsNoImageAndACanvasDoes() {
        func item(_ role: String, _ frame: CGRect) -> Item {
            Item(
                element: Element.app(getpid()), axRole: "", role: role, label: "a", value: nil, frame: frame, isEnabled: true,
                isSecure: false)
        }
        var reading = ElementReader.Reading()
        reading.items = [item("page", CGRect(x: 0, y: 0, width: 800, height: 600)), item("button", CGRect(x: 10, y: 10, width: 50, height: 20))]
        #expect(!reading.needsImage)
        reading.blind = [CGRect(x: 0, y: 0, width: 800, height: 600)]
        #expect(!reading.needsImage)
        reading.blind = [CGRect(x: 0, y: 100, width: 800, height: 500)]
        #expect(reading.needsImage)
        #expect(ElementReader.Reading().needsImage)
    }

    @Test func onlyAFrameworkThatDrawsPagesMakesABrowser() throws {
        let app = FileManager.default.temporaryDirectory.appending(path: "\(UUID()).app")
        defer { try? FileManager.default.removeItem(at: app) }
        let executable = app.appending(path: "Contents/MacOS/Shop").path(percentEncoded: false)
        func add(_ path: String) throws {
            try FileManager.default.createDirectory(at: app.appending(path: "Contents/Frameworks/\(path)"), withIntermediateDirectories: true)
        }
        try add("Shop Helper (Renderer).app")
        try add("Sparkle.framework/Helpers/Updater.app")
        #expect(!WebPage.isChromium(executable: executable))
        try add("Shop Framework.framework/Helpers/Shop Helper (Renderer).app")
        #expect(WebPage.isChromium(executable: executable))
    }

    @Test func textsGoFirstWhenThereAreTooManyElements() {
        let items = (0..<200).flatMap { [item("staticText", "t\($0)"), item("button", "b\($0)")] }
        let kept = ElementReader.fit(items)
        #expect(kept.count == 300)
        #expect(kept.filter { $0.role == "button" }.count == 200)
        #expect(kept.prefix(3).map(\.label) == ["t0", "b0", "t1"])
    }

    @Test func aScrollShowsTheItemAboutAsFarAway() {
        let list = CGRect(x: 0, y: 100, width: 200, height: 100)
        let rows = (0..<20).map { CGRect(x: 0, y: 40 + CGFloat($0) * 20, width: 200, height: 20) }
        // Rows 3 to 7 are in sight. Row 10 ends 60 points below them.
        #expect(ShowItem.nearest(rows, to: list, .init(dx: 0, dy: 60)).first == 10)
        #expect(ShowItem.nearest(rows, to: list, .init(dx: 0, dy: 5_000)).first == 19)
        #expect(ShowItem.nearest(rows, to: list, .init(dx: 0, dy: -40)).first == 1)
        #expect(ShowItem.nearest(rows, to: list, .init(dx: 40, dy: 0)).isEmpty)
    }

    /// Chromium's frames for a list of rows 20 apart, of which rows 5 to 8 are in sight.
    @Test func itemsCutDownToAnEdgeAreCounted() {
        let list = CGRect(x: 0, y: 100, width: 200, height: 80)
        let rows = (0..<30).map { row in
            switch row {
            case ..<5: CGRect(x: 0, y: 100, width: 40, height: 1)
            case 5...8: CGRect(x: 0, y: 100 + (row - 5) * 20, width: 40, height: 17)
            default: CGRect(x: 0, y: 179, width: 40, height: 1)
            }
        }
        let items = rows.map { (frame: $0, level: 0) }
        #expect(ShowItem.clipped(items, by: list, .init(dx: 0, dy: 60)) == 11)
        #expect(ShowItem.clipped(items, by: list, .init(dx: 0, dy: 5_000)) == 29)
        #expect(ShowItem.clipped(items, by: list, .init(dx: 0, dy: -40)) == 3)
        #expect(ShowItem.clipped(items, by: list, .init(dx: 40, dy: 0)) == nil)
    }

    @Test func aScrollMovesByPointsAndStopsAtTheEnds() {
        #expect(Scroll.target(0.5, 100, 1_000) == 0.6)
        #expect(Scroll.target(0.95, 100, 1_000) == 1)
        #expect(Scroll.target(0.05, -100, 1_000) == 0)
    }
}

struct PictureTests {
    private func solid(_ grey: CGFloat, _ width: Int, _ height: Int) -> CGImage {
        let canvas = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        canvas.setFillColor(red: grey, green: grey, blue: grey, alpha: 1)
        canvas.fill(CGRect(x: 0, y: 0, width: width, height: height))
        return canvas.makeImage()!
    }

    @Test func windowsLieWhereTheyAreAndTheRestIsGrey() throws {
        let area = CGRect(x: 50, y: 50, width: 100, height: 100)
        let parts = [(solid(1, 100, 50), CGRect(x: 50, y: 50, width: 100, height: 50)), (solid(0, 20, 20), CGRect(x: 50, y: 50, width: 20, height: 20))]
        let picture = try #require(Picture.compose(parts.map { ($0.0, $0.1) }, in: area, scale: 1))
        let grey = try #require(Grey(picture))
        #expect(grey.pixels[5 * 100 + 5] < 5)
        #expect(grey.pixels[5 * 100 + 60] > 250)
        #expect((100...150).contains(grey.pixels[80 * 100 + 50]))
    }

    @Test func anImageIsPNGOrAJPEGThatFits() throws {
        let image = try #require(Picture.encode(solid(1, 100, 50)))
        #expect(image.mimeType == "image/png" && image.width == 100 && image.height == 50)
        #expect(Data(base64Encoded: image.data)?.starts(with: [0x89, 0x50, 0x4E, 0x47]) == true)

        var noise = SystemRandomNumberGenerator()
        let bytes = Data((0..<400 * 400 * 4).map { _ in UInt8.random(in: 0...255, using: &noise) })
        let busy = CGImage(
            width: 400, height: 400, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: 1_600, space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: CGDataProvider(data: bytes as CFData)!,
            decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
        let small = try #require(Picture.encode(busy, limit: 200_000))
        #expect(small.mimeType == "image/jpeg" && small.data.utf8.count <= 200_000)
        #expect(Picture.encode(busy, limit: 100) == nil)
    }

    @Test func aChangeCountsAndNoiseDoesNot() {
        let before = Grey(width: 4, height: 2, pixels: [0, 0, 0, 0, 100, 100, 100, 100])
        let after = Grey(width: 4, height: 2, pixels: [10, 0, 0, 200, 100, 100, 100, 100])
        #expect(before.changes(to: after) == [3])
        #expect((0..<8).filter { before.isIn(CGRect(x: 2, y: 0, width: 9, height: 1), $0) } == [2, 3])
        #expect(before.changes(to: Grey(width: 1, height: 1, pixels: [0])).count == 8)
    }
}

@MainActor struct KeymapTests {
    private func keymap(_ id: String) throws -> Keymap {
        let filter = [kTISPropertyInputSourceID: "com.apple.keylayout.\(id)"] as CFDictionary
        let sources = TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource]
        return Keymap(try #require(sources?.first))
    }

    @Test func aCharacterIsFoundWhereTheLayoutHasIt() throws {
        let us = try keymap("US")
        #expect(us.stroke(for: "a", []) == Stroke(code: 0, modifiers: []))
        #expect(us.stroke(for: "A", []) == Stroke(code: 0, modifiers: [.shift]))
        #expect(us.stroke(for: "a", [.shift]) == Stroke(code: 0, modifiers: [.shift]))
        #expect(us.stroke(for: "return", [.command]) == Stroke(code: 36, modifiers: [.command]))

        let german = try keymap("German")
        #expect(german.stroke(for: "z", []) == Stroke(code: 16, modifiers: []))
        #expect(german.stroke(for: "@", []) == Stroke(code: 37, modifiers: [.option]))
        #expect(try keymap("French").stroke(for: "1", []) == Stroke(code: 18, modifiers: [.shift]))
    }

    @Test func aCharacterTheLayoutLacksHasNoKey() throws {
        let russian = try keymap("Russian")
        #expect(russian.stroke(for: "q", []) == nil)
        // With Command it does.
        #expect(russian.stroke(for: "s", [.command]) == Stroke(code: 1, modifiers: [.command]))
        #expect(Keymap(layout: nil).stroke(for: "a", []) == nil)
    }

    @Test func aMenuShortcutMatchesWithItsModifiers() {
        #expect(MenuCommand.modifiers(0) == [.command])
        #expect(MenuCommand.modifiers(8 | 1) == [.shift])
        #expect(MenuCommand.matches(("B", [.command]), "b", [.command]))
        #expect(!MenuCommand.matches(("B", [.command]), "b", [.command, .shift]))
        #expect(MenuCommand.matches(("+", [.command]), "+", [.command, .shift]))
    }
}
