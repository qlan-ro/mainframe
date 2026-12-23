import CoreGraphics

/// A small grey picture, only to tell whether something in a window changed.
struct Grey: Equatable {
    let width: Int
    let height: Int
    let pixels: [UInt8]

    init(width: Int, height: Int, pixels: [UInt8]) {
        self.width = width
        self.height = height
        self.pixels = pixels
    }

    init?(_ image: CGImage) {
        var pixels = [UInt8](repeating: 0, count: image.width * image.height)
        let isDrawn = pixels.withUnsafeMutableBytes { buffer in
            let canvas = CGContext(
                data: buffer.baseAddress, width: image.width, height: image.height, bitsPerComponent: 8,
                bytesPerRow: image.width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
            canvas?.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
            return canvas != nil
        }
        guard isDrawn else { return nil }
        self.init(width: image.width, height: image.height, pixels: pixels)
    }

    /// Where the two differ. Everything, when their sizes do.
    func changes(to other: Grey) -> Set<Int> {
        guard width == other.width, height == other.height else { return Set(pixels.indices) }
        return Set(pixels.indices.filter { abs(Int(pixels[$0]) - Int(other.pixels[$0])) > 24 })
    }

    /// The pixels in `rect`, which counts from the top left corner.
    func indices(in rect: CGRect) -> Set<Int> {
        let rect = rect.integral.intersection(CGRect(x: 0, y: 0, width: width, height: height))
        guard !rect.isEmpty else { return [] }
        return Set((Int(rect.minY)..<Int(rect.maxY)).flatMap { y in (Int(rect.minX)..<Int(rect.maxX)).map { y * width + $0 } })
    }
}
