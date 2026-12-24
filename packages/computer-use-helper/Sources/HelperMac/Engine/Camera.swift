import CoreGraphics
import Foundation
import HelperCore
import ImageIO
@preconcurrency import ScreenCaptureKit
import UniformTypeIdentifiers

/// Takes pictures of the windows of one place and of nothing else.
final class Camera: @unchecked Sendable {
    private let shots: [(filter: SCContentFilter, frame: CGRect)]
    private let windows: [ScreenWindow]
    private let area: CGRect

    init(_ place: Place) throws {
        try Self.checkAccess()
        area = place.area
        windows = place.windows
        let ids = place.windows.map(\.id)
        shots = try wait {
            let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
            return ids.compactMap { id in
                content.windows.first { $0.windowID == id }.map { (SCContentFilter(desktopIndependentWindow: $0), $0.frame) }
            }
        }
        // A window that is missing here would be missing in the image without a word.
        if shots.count != ids.count { throw EngineError.refused(.windowChanged) }
    }

    /// Whether it still takes pictures of what `place` is.
    func shows(_ place: Place) -> Bool {
        area == place.area && windows.map(\.id) == place.windows.map(\.id) && windows.map(\.frame) == place.windows.map(\.frame)
    }

    static func checkAccess() throws {
        guard CGPreflightScreenCaptureAccess() else { throw EngineError.noAccess(.screenRecording) }
    }

    func picture(scale: CGFloat) throws -> CGImage {
        let images = try wait { [self] in
            var images: [CGImage] = []
            for shot in shots {
                let options = SCStreamConfiguration()
                options.width = max(1, Int((shot.frame.width * scale).rounded()))
                options.height = max(1, Int((shot.frame.height * scale).rounded()))
                options.showsCursor = false
                options.ignoreShadowsSingleWindow = true
                images.append(try await SCScreenshotManager.captureImage(contentFilter: shot.filter, configuration: options))
            }
            return images
        }
        guard let picture = Picture.compose(zip(images, shots.map(\.frame)).map { ($0, $1) }, in: area, scale: scale) else {
            throw EngineError.refused(.other)
        }
        return picture
    }
}

/// ScreenCaptureKit is async. The engine's thread isn't, and it is never a shared one, so it may wait.
private func wait<Value>(_ body: @escaping @Sendable () async throws -> Value) throws -> Value {
    let box = Box<Value>()
    let done = DispatchSemaphore(value: 0)
    Task.detached {
        do { box.result = .success(try await body()) } catch { box.result = .failure(error) }
        done.signal()
    }
    guard done.wait(timeout: .now() + 4) == .success, let result = box.result else {
        throw EngineError.refused(.timedOut)
    }
    do {
        return try result.get()
    } catch let error as SCStreamError where error.code == .userDeclined {
        throw EngineError.noAccess(.screenRecording)
    } catch {
        throw EngineError.refused(.other)
    }
}

private final class Box<Value>: @unchecked Sendable {
    var result: Result<Value, any Error>?
}

enum Picture {
    /// Puts the windows where they are on the screen, on plain grey.
    static func compose(_ parts: [(image: CGImage, frame: CGRect)], in area: CGRect, scale: CGFloat) -> CGImage? {
        let width = max(1, min(Limits.imageEdge, Int((area.width * scale).rounded())))
        let height = max(1, min(Limits.imageEdge, Int((area.height * scale).rounded())))
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
            let canvas = CGContext(
                data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { return nil }
        canvas.setFillColor(red: 0.5, green: 0.5, blue: 0.5, alpha: 1)
        canvas.fill(CGRect(x: 0, y: 0, width: width, height: height))
        for (image, frame) in parts {
            let x = (frame.minX - area.minX) * scale
            let y = CGFloat(height) - (frame.maxY - area.minY) * scale
            canvas.draw(image, in: CGRect(x: x, y: y, width: frame.width * scale, height: frame.height * scale))
        }
        return canvas.makeImage()
    }

    /// PNG when it fits, or else JPEG of a quality that does.
    static func encode(_ image: CGImage, limit: Int = Limits.imageBase64Bytes) -> Seen.Image? {
        let ways: [(UTType, Double)] = [(.png, 1), (.jpeg, 0.85), (.jpeg, 0.6), (.jpeg, 0.35), (.jpeg, 0.1)]
        for (type, quality) in ways {
            let data = NSMutableData()
            guard let file = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil) else { continue }
            CGImageDestinationAddImage(file, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
            guard CGImageDestinationFinalize(file) else { continue }
            let text = (data as Data).base64EncodedString()
            if text.utf8.count <= limit, let mime = type.preferredMIMEType {
                return Seen.Image(mimeType: mime, width: image.width, height: image.height, data: text)
            }
        }
        return nil
    }
}
