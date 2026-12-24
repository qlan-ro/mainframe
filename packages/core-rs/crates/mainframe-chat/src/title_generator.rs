//! Callers must hand these functions [`mainframe_types::message_markers::visible_message_text`]
//! output, not a raw wire body — a title has to read like the message did.

use mainframe_services::settings::read_setting;
use mainframe_types::settings_kv::SettingsKv;

/// Deterministic fallback title: the first user message, cleaned and truncated at
/// a word boundary.
pub(crate) fn derive_title_from_message(content: &str) -> String {
    let cleaned = collapse_whitespace(content);
    let chars: Vec<char> = cleaned.chars().collect();
    if chars.len() <= 50 {
        return cleaned;
    }
    let truncated = &chars[..50];
    let last_space = truncated.iter().rposition(|c| *c == ' ');
    let head: String = match last_space {
        Some(idx) if idx > 20 => truncated[..idx].iter().collect(),
        _ => truncated.iter().collect(),
    };
    mainframe_types::chat_text::with_ellipsis(&head)
}

/// Which CLI generates the title for `adapter_id`: its `titleBinary` setting, else the
/// `executablePath` its chats run, else its own name on `PATH`. Never another adapter's
/// CLI, which may not be installed (#275).
pub(crate) async fn resolve_title_binary(settings: &dyn SettingsKv, adapter_id: &str) -> String {
    for field in ["titleBinary", "executablePath"] {
        let key = format!("{adapter_id}.{field}");
        let saved = read_setting(settings, "provider", &key).await;
        if let Some(binary) = saved.filter(|binary| !binary.is_empty()) {
            return binary;
        }
    }
    adapter_id.to_string()
}

/// `content.replace(/\s+/g, ' ').trim()` — collapse whitespace runs to a single
/// space and trim.
fn collapse_whitespace(content: &str) -> String {
    let mut out = String::new();
    let mut prev_ws = false;
    for c in content.chars() {
        if c.is_whitespace() {
            if !prev_ws {
                out.push(' ');
                prev_ws = true;
            }
        } else {
            out.push(c);
            prev_ws = false;
        }
    }
    out.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use mainframe_types::settings_kv::MemorySettings;

    #[tokio::test]
    async fn title_binary_is_the_title_setting_then_the_chats_own_cli() {
        for (title, executable, expected) in [
            ("", "", "codex"),
            ("", "/opt/codex", "/opt/codex"),
            ("/custom/bin", "/opt/codex", "/custom/bin"),
        ] {
            let settings = MemorySettings::default()
                .with("provider", "codex.titleBinary", title)
                .with("provider", "codex.executablePath", executable);
            assert_eq!(resolve_title_binary(&settings, "codex").await, expected);
            assert_eq!(resolve_title_binary(&settings, "claude").await, "claude");
        }
    }

    #[test]
    fn short_message_is_returned_verbatim_after_collapse() {
        assert_eq!(
            derive_title_from_message("  Fix   the  bug  "),
            "Fix the bug"
        );
    }

    #[test]
    fn long_message_truncates_at_a_word_boundary_with_ellipsis() {
        let input =
            "Refactor the authentication layer and migrate every provider to the new token flow";
        let out = derive_title_from_message(input);
        assert!(out.ends_with('\u{2026}'));
        assert!(out.chars().count() <= 51);
        assert!(!out.contains("  "));
    }
}
