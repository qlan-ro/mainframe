/// Apps nobody is ever asked for: they would give an agent this Mac, its secrets or Mainframe's own
/// approvals. The daemon carries the same list in `mainframe-computer/src/blocked.rs`, and a test
/// compares the two.
public enum Blocked {
    /// Starts of bundle IDs, in lower case.
    static let starts = [
        // Mainframe and its helper.
        "ro.qlan.mainframe",
        // Terminals.
        "co.zeit.hyper",
        "com.apple.terminal",
        "com.github.wez.wezterm",
        "com.googlecode.iterm2",
        "com.mitchellh.ghostty",
        "com.raphaelamorim.rio",
        "dev.commandline.waveterm",
        "dev.warp.",
        "io.alacritty",
        "net.kovidgoyal.kitty",
        "org.alacritty",
        "org.tabby",
        // Editors that have a terminal or run shell commands.
        "com.apple.scripteditor",
        "com.barebones.bbedit",
        "com.exafunction.windsurf",
        "com.google.android.studio",
        "com.google.antigravity",
        "com.jetbrains.",
        "com.macromates.textmate",
        "com.microsoft.vscode",
        "com.neovide.neovide",
        "com.panic.nova",
        "com.todesktop.230313mzl4w4u92",
        "com.vscodium",
        "dev.zed.",
        "org.gnu.emacs",
        "org.vim.macvim",
        // System Settings, and the dialogs macOS asks for permissions and passwords in.
        "com.apple.accessibility.universalaccessauthwarn",
        "com.apple.coreservices.uiagent",
        "com.apple.localauthentication",
        "com.apple.loginwindow",
        "com.apple.notificationcenterui",
        "com.apple.securityagent",
        "com.apple.systempreferences",
        "com.apple.usernotificationcenter",
        // Passwords.
        "com.1password.",
        "com.agilebits.onepassword",
        "com.apple.keychainaccess",
        "com.apple.passwords",
        "com.bitwarden.",
        "com.callpod.keeper",
        "com.dashlane.",
        "com.lastpass.",
        "com.markmcguill.strongbox",
        "com.nordpass.",
        "in.sinew.enpass",
        "me.proton.pass",
        "org.keepassxc.",
    ]

    /// macOS compares bundle IDs without case, and so does this.
    public static func contains(_ bundleId: String) -> Bool {
        let bundleId = bundleId.lowercased()
        return starts.contains { bundleId.hasPrefix($0) }
    }
}
