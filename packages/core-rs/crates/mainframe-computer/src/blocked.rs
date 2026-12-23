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
            "COM.APPLE.SECURITYAGENT",
        ] {
            assert!(is_blocked(app), "{app}");
        }
        for app in [
            "com.apple.Notes",
            "com.apple.finder",
            "com.google.Chrome",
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
