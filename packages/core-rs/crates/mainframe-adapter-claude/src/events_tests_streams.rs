//! The process's output pipes: how bytes become events, and which stderr
//! lines are failures.

use super::*;

#[test]
fn stdout_delivers_each_whole_line_once_however_it_is_chunked() {
    let text = "before — · 🦀 中文 after";
    let line = |text: &str| {
        let event = assistant(json!([{"type": "text", "text": text}]));
        format!("{event}\n").into_bytes()
    };
    let mut broken = line("broken: X");
    let position = broken.iter().position(|byte| *byte == b'X').unwrap();
    broken[position] = 0xff;
    let lines = [
        (b"not json at all\n".to_vec(), None),
        (b"\n".to_vec(), None),
        (line(text), Some(text)),
        (broken, Some("broken: \u{fffd}")),
        (line("next ·"), Some("next ·")),
    ];
    let bytes: Vec<u8> = lines.iter().flat_map(|(line, _)| line.clone()).collect();
    for size in 1..=bytes.len() {
        let (session, sink) = (session(), RecordingSink::default());
        let mut read = 0;
        for chunk in bytes.chunks(size) {
            handle_stdout(&session, chunk, &sink);
            read += chunk.len();
            let mut end = 0;
            let whole = lines.iter().take_while(|(line, _)| {
                end += line.len();
                end <= read
            });
            let expected: Vec<_> = whole.filter_map(|(_, text)| *text).collect();
            let messages = sink.all("on_message");
            let texts: Vec<_> = messages.iter().map(|m| &m["content"][0]["text"]).collect();
            assert_eq!(texts, expected, "{size}-byte reads, {read} bytes in");
        }
    }
}

#[test]
fn stderr_reports_failures_and_keeps_notices_out_of_them() {
    let error = |line: &str| vec![("on_error", json!(line))];
    let untrusted = "Ignoring 4 permissions.allow entries from .claude/settings.local.json: this workspace has not been trusted. Run Claude Code interactively here once...";
    let connectors = "⚠ claude.ai connectors are disabled because ANTHROPIC_API_KEY or another auth source is set and takes precedence over your claude.ai login · Unset it to load your organization's connectors";
    let notice = |severity: &str, title: &str| {
        vec![("on_notice", json!({"severity": severity, "title": title}))]
    };
    let managed = "Claude reported a managed settings notice. Check /status for details.";
    let model =
        r#"[claude-code:unrecognized_model] {"model":"gpt-6-astra","query_source":"compact"}"#;
    let mut cases = vec![
        ("Warning: some deprecation\n", vec![]),
        ("   \n", vec![]),
        (
            untrusted,
            vec![("on_trust_required", json!("/home/me/proj"))],
        ),
        (
            connectors,
            notice(
                "info",
                "Claude account connectors are unavailable while using API or proxy authentication.",
            ),
        ),
        (model, vec![]),
        (
            "Two Claude Code config files exist: this run uses /h/.claude/.config.json, not /h/.claude.json.",
            notice(
                "warning",
                "Claude found two config files and is using only one of them.",
            ),
        ),
        ("Managed settings notices:", notice("info", managed)),
    ];
    for failure in [
        "Something went wrong",
        "Managed settings failed to load; policies from the failed source are NOT in effect:",
        "FatalError: this workspace has not been trusted and the process crashed unexpectedly",
        "API Error: 400 unknown model gpt-6-astra",
        "[claude-code:other_error] request failed",
    ] {
        cases.push((failure, error(failure)));
    }
    for (line, expected) in cases {
        let sink = RecordingSink::default();
        let session = session_at("/home/me/proj", Arc::default());
        handle_stderr(&session, line, &sink, &mut false);
        assert_eq!(sink.0.into_inner().unwrap(), expected, "{line}");
    }
}
