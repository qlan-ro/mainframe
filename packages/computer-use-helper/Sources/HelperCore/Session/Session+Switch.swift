/// Whether Computer Use is on. The daemon can ask for it, and only the person can say yes, in a
/// panel of the helper. Switching it off needs nobody.
extension Session {
    enum Switch: Equatable {
        case off
        /// The person has to confirm the time it was switched on that has this ID.
        case waiting(String)
        case on
    }

    /// The daemon says that its setting is on, and since when.
    func switchOn(_ id: String) {
        power = .waiting(id)
        if isConfirmed(id) { return isOn(id) }
        reply(.switched(.waiting))
        confirmSwitch()
    }

    /// Asks again too, after the screen was locked. Until then the keychain couldn't be read either.
    func confirmSwitch() {
        guard case .waiting(let id) = power, !isLocked else { return }
        if isConfirmed(id) { return isOn(id) }
        parts.panels.switchOn { [weak self] yes in
            guard let self, power == .waiting(id) else { return }
            takeDownPanel()
            guard yes else {
                power = .off
                return reply(.switched(.refused))
            }
            keep(id)
            isOn(id)
        }
    }

    /// The person switched it off in Mainframe. The next time asks again, whatever its ID is.
    func switchOff() {
        endEverything(.interrupted)
        forgetSwitch()
        confirmedSwitch = nil
        keep(nil)
    }

    /// The daemon is gone or greets anew.
    func forgetSwitch() {
        if case .waiting = power { takeDownPanel() }
        power = .off
    }

    private func isConfirmed(_ id: String) -> Bool {
        !id.isEmpty && (id == confirmedSwitch || id == Kept(from: parts.vault).switchId)
    }

    private func isOn(_ id: String) {
        confirmedSwitch = id
        power = .on
        reply(.switched(.on))
        onSwitchedOn()
    }

    private func keep(_ id: String?) {
        var kept = Kept(from: parts.vault)
        guard kept.switchId != id else { return }
        kept.switchId = id
        kept.save(to: parts.vault)
    }
}
