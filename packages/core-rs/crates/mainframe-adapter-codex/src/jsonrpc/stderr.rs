fn is_rfc3339_prefix(ts: &str) -> bool {
    let b = ts.as_bytes();
    // yyyy-mm-ddT + at least one time char + Z
    b.len() > 12
        && b.ends_with(b"Z")
        && b[..4].iter().all(u8::is_ascii_digit)
        && b[4] == b'-'
        && b[5..7].iter().all(u8::is_ascii_digit)
        && b[7] == b'-'
        && b[8..10].iter().all(u8::is_ascii_digit)
        && b[10] == b'T'
        && b[11..b.len() - 1]
            .iter()
            .all(|c| c.is_ascii_digit() || *c == b':' || *c == b'.')
}

/// `<rfc3339> <LEVEL> <target>: <message>` — the codex binary's tracing format.
/// Hand-rolled (no regex crate); requires something to follow the level.
pub(super) fn is_tracing_line(message: &str) -> bool {
    let mut parts = message.split_whitespace();
    let Some(ts) = parts.next() else {
        return false;
    };
    if !is_rfc3339_prefix(ts) {
        return false;
    }
    if !matches!(
        parts.next(),
        Some("TRACE" | "DEBUG" | "INFO" | "WARN" | "ERROR")
    ) {
        return false;
    }
    parts.next().is_some()
}

/// The app-server discards panicked task handles and can still exit 0, so a panic is only
/// detectable on stderr. Latched during the run and reported at exit, never mid-run.
pub(super) fn is_panic_line(message: &str) -> bool {
    message.starts_with("thread '") && message.contains("panicked")
}

#[cfg(test)]
mod stderr_tests {
    use super::{is_panic_line, is_tracing_line};

    #[test]
    fn panics_and_tracing_output_are_told_apart_from_other_stderr() {
        // The #237 repro: an unauthenticated remote MCP server makes codex log this on every
        // startup while the run itself proceeds fine.
        let rmcp = "2026-07-13T13:10:39.248771Z ERROR rmcp::transport::worker: worker quit with fatal: \
                    Transport channel closed, when AuthRequired(AuthRequiredError { .. })";
        for (line, panic, tracing) in [
            (
                "thread 'tokio-runtime-worker' panicked at src/foo.rs:1:1",
                true,
                false,
            ),
            (rmcp, false, true),
            ("2TgarbageZ ERROR foo: bar", false, false),
            ("2026-07-13T13:10:39.248771Z ERROR", false, false),
            ("2026-07-13T13:10:39.248771Z", false, false),
            ("ERROR rmcp: no leading timestamp", false, false),
            ("error: unexpected argument '--nope'", false, false),
            ("", false, false),
        ] {
            assert_eq!(is_panic_line(line), panic, "{line:?}");
            assert_eq!(is_tracing_line(line), tracing, "{line:?}");
        }
    }
}
