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
        // Code editors.
        "com.apple.dt.xcode",
        "com.apple.scripteditor",
        "com.barebones.bbedit",
        "com.exafunction.windsurf",
        "com.github.atom",
        "com.google.android.studio",
        "com.google.antigravity",
        "com.jetbrains.",
        "com.macromates.textmate",
        "com.microsoft.vscode",
        "com.neovide.neovide",
        "com.panic.nova",
        "com.sublimetext.",
        "com.todesktop.230313mzl4w4u92",
        "com.vscodium",
        "dev.zed.",
        "org.gnu.emacs",
        "org.vim.macvim",
        // System Settings and Finder.
        "com.apple.finder",
        "com.apple.systempreferences",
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
        // Browsers.
        "ai.perplexity.comet",
        "app.zen-browser.",
        "com.apple.safari",
        "com.brave.browser",
        "com.duckduckgo.macos.browser",
        "com.google.chrome",
        "com.kagi.kagimacos",
        "com.microsoft.edgemac",
        "com.openai.atlas",
        "com.operasoftware.",
        "com.vivaldi.vivaldi",
        "company.thebrowser.",
        "io.gitlab.librewolf",
        "net.waterfox.",
        "org.chromium.",
        "org.mozilla.firefox",
        "org.mozilla.nightly",
        "org.torproject.torbrowser",
        "ru.yandex.desktop.yandex-browser",
    ]

    /// macOS compares bundle IDs without case, and so does this.
    public static func contains(_ bundleId: String) -> Bool {
        let bundleId = bundleId.lowercased()
        return starts.contains { bundleId.hasPrefix($0) }
    }
}
