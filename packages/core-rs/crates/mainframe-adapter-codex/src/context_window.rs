//! Codex model context windows. `model/list` carries no window,
//! so this is a snapshot of codex-cli rust-v0.169.1's `models.json`
//! (`codex-rs/models-manager/models.json`), consulted only when the wire's
//! own `tokenUsage.modelContextWindow` is absent. Rows past
//! `codex-auto-review` are older ids the file has since dropped.

/// Codex reports `context_window * effective_context_window_percent / 100` as
/// `modelContextWindow`; no packaged model overrides the percent's default.
const EFFECTIVE_CONTEXT_WINDOW_PERCENT: i64 = 95;

/// Falls back for a model id the table doesn't recognize — codex-cli's own
/// packaged default for its common models.
pub(crate) const DEFAULT_CODEX_CONTEXT_WINDOW: i64 = 272_000;

/// Raw `context_window` values, verbatim from `models.json`.
const KNOWN_WINDOWS: &[(&str, i64)] = &[
    ("gpt-6.2-sol", 500_000),
    ("gpt-6.2-astra", 272_000),
    ("gpt-6-astra", 272_000),
    ("gpt-6.1-sol", 500_000),
    ("gpt-6.1-terra", 500_000),
    ("gpt-6-sol", 272_000),
    ("gpt-6-luna", 272_000),
    ("gpt-5.6-sol", 272_000),
    ("gpt-5.6-terra", 272_000),
    ("gpt-5.6-luna", 272_000),
    ("gpt-daybreak-blue-latest", 272_000),
    ("gpt-daybreak-red-latest", 372_000),
    ("gpt-5.5", 272_000),
    ("codex-auto-review", 272_000),
    ("gpt-5.4", 272_000),
    ("gpt-5.4-mini", 272_000),
    ("gpt-5.2", 272_000),
];

fn raw_context_window(id: &str) -> Option<i64> {
    KNOWN_WINDOWS
        .iter()
        .find(|(known_id, _)| *known_id == id)
        .map(|(_, window)| *window)
}

/// The usable window Codex would report on the wire for a known model id, with
/// no default — callers that must not guess (the emission path) use this.
pub(crate) fn known_context_window(id: Option<&str>) -> Option<i64> {
    raw_context_window(id?).map(|window| window * EFFECTIVE_CONTEXT_WINDOW_PERCENT / 100)
}

/// The raw `models.json` window for a known id, or the packaged default — the
/// catalog path (`AdapterModel.contextWindow`), which always needs a divisor.
pub(crate) fn catalog_context_window(id: &str) -> i64 {
    raw_context_window(id).unwrap_or(DEFAULT_CODEX_CONTEXT_WINDOW)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_windows_are_usable_while_catalog_windows_stay_raw() {
        for (id, raw, usable) in [
            ("gpt-6.2-sol", 500_000, Some(475_000)),
            ("gpt-6.1-sol", 500_000, Some(475_000)),
            ("gpt-6.2-astra", 272_000, Some(258_400)),
            ("gpt-daybreak-red-latest", 372_000, Some(353_400)),
            ("some-future-model", DEFAULT_CODEX_CONTEXT_WINDOW, None),
        ] {
            assert_eq!(known_context_window(Some(id)), usable, "{id}");
            assert_eq!(catalog_context_window(id), raw, "{id}");
        }
    }
}
