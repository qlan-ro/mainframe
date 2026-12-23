//! Apps nobody may be asked for: they would give an agent this Mac, its
//! secrets or Mainframe's own approvals. The helper refuses the same ones, and
//! more that it recognizes by what the app itself declares.

/// Starts of bundle IDs, in lower case.
const BLOCKED: &[&str] = &[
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
];

/// macOS compares bundle IDs without case, and so does this.
#[must_use]
pub fn is_blocked(bundle_id: &str) -> bool {
    let bundle_id = bundle_id.to_ascii_lowercase();
    BLOCKED.iter().any(|start| bundle_id.starts_with(start))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_blocked_kinds_are_blocked_in_any_case_and_other_apps_are_not() {
        for app in [
            "ro.qlan.mainframe",
            "ro.qlan.mainframe.computer-helper",
            "com.apple.Terminal",
            "com.microsoft.VSCodeInsiders",
            "com.apple.systempreferences",
            "com.1password.1password",
            "com.apple.keychainaccess",
            "COM.APPLE.FINDER",
            "com.google.Chrome.canary",
        ] {
            assert!(is_blocked(app), "{app}");
        }
        for app in [
            "com.apple.Notes",
            "org.mozilla.thunderbird",
            "com.example.Shop",
        ] {
            assert!(!is_blocked(app), "{app}");
        }
    }

    #[test]
    fn every_entry_can_match() {
        for start in BLOCKED {
            assert_eq!(*start, start.to_ascii_lowercase());
        }
    }
}
