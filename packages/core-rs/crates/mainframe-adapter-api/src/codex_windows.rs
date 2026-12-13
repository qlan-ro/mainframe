//! Raw windows from codex-cli rust-v0.169.1's codex-rs/models-manager/models.json.
//! The rows after codex-auto-review preserve older IDs dropped upstream.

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

pub fn raw_context_window(id: &str) -> Option<i64> {
    KNOWN_WINDOWS
        .iter()
        .find(|(known_id, _)| *known_id == id)
        .map(|(_, window)| *window)
}
