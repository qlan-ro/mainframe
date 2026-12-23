import CoreGraphics

/// Where an input event came from.
public enum Hardware {
    /// Marks every event the helper posts itself.
    static let ownMark: Int64 = 0x4D46_4355

    /// Whether `event` came from a mouse, trackpad or keyboard, as far as macOS tells. An event
    /// another process posts carries that process's ID, and one made from nothing another source.
    public static func made(_ event: CGEvent?) -> Bool {
        guard let event else { return false }
        return event.getIntegerValueField(.eventSourceUnixProcessID) == 0
            && event.getIntegerValueField(.eventSourceStateID) == Int64(CGEventSourceStateID.hidSystemState.rawValue)
            && event.getIntegerValueField(.eventSourceUserData) == 0
    }
}
