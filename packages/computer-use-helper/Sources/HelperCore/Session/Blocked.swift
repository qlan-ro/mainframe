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
        "com.apple.dt.instruments",
        "com.apple.dt.xcode",
        "com.apple.scripteditor",
        "com.barebones.bbedit",
        "com.coteditor.",
        "com.exafunction.windsurf",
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
        // Other coding agents.
        "ai.opencode.",
        "com.anthropic.",
        "com.openai.chat",
        "com.openai.codex",
        "com.trae.",
        "dev.kiro.",
        // Automation, containers, and launchers with commands.
        "at.obdev.launchbar",
        "com.apple.automator",
        "com.apple.shortcuts",
        "com.apple.spotlight",
        "com.docker.",
        "com.hegenberg.bettertouchtool",
        "com.raycast.",
        "com.runningwithcrayons.alfred",
        "com.stairways.keyboardmaestro",
        "dev.kdrag0n.macvirt",
        "io.podmandesktop.",
        "org.hammerspoon.",
        // Other machines.
        "com.apple.remotedesktop",
        "com.apple.screencontinuity",
        "com.apple.screensharing",
        "com.carriez.rustdesk",
        "com.citrix.",
        "com.google.chromeremotedesktop",
        "com.microsoft.rdc",
        "com.nomachine.",
        "com.p5sys.jump",
        "com.philandro.anydesk",
        "com.realvnc.",
        "com.splashtop.",
        "com.teamviewer.",
        "tv.parsec.",
        // System Settings, and the dialogs macOS asks for permissions and passwords in.
        "com.apple.accessibility.universalaccessauthwarn",
        "com.apple.controlcenter",
        "com.apple.coreservices.uiagent",
        "com.apple.directoryutility",
        "com.apple.dock",
        "com.apple.installer",
        "com.apple.localauthentication",
        "com.apple.loginwindow",
        "com.apple.notificationcenterui",
        "com.apple.securityagent",
        "com.apple.systempreferences",
        "com.apple.systemuiserver",
        "com.apple.tcc.",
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
