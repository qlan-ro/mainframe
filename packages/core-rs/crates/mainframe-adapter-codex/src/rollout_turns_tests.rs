//! Parity of the streamed rollout conversion with the old whole-string one,
//! plus an opt-in large-file timing run (`--ignored`, see `bench_pr_scan`).
#![allow(clippy::unwrap_used, clippy::expect_used, reason = "Test assertions")]

use super::*;
use fixtures::*;
use mainframe_adapter_api::pr_detection::scan_history_for_prs;
use serde_json::json;

fn stream(
    raw: &[u8],
    capacity: usize,
    keep: &mut dyn FnMut(&ChatMessage) -> bool,
) -> Option<Scanned> {
    let reader = || BufReader::with_capacity(capacity, raw);
    let start = forked_start(reader())?;
    convert_rollout_stream(reader(), "t", start, keep).ok()
}

fn render(messages: &[ChatMessage]) -> Vec<Value> {
    let mut rendered: Vec<Value> = messages.iter().map(|m| json!(m)).collect();
    for message in &mut rendered {
        // Ids come from the conversion counter and must match; only the
        // timestamp is taken from the clock.
        message.as_object_mut().unwrap().remove("timestamp");
    }
    rendered
}

/// Old and new must agree on the messages, and the kept ones must still hold
/// every PR link, which are returned in order.
fn assert_parity(name: &str, raw: &str) -> Vec<u32> {
    let old = convert_rollout_whole_string(raw, "t");
    let links = scan_history_for_prs(&old);
    for capacity in [1, 7, 64, 8192, CHUNK_SIZE] {
        let case = format!("{name}, capacity {capacity}");
        let all = stream(raw.as_bytes(), capacity, &mut |_| true).unwrap();
        assert_eq!(render(&all.messages), render(&old), "{case}");
        let mut filter = ScanFilter::default();
        let kept = stream(raw.as_bytes(), capacity, &mut |m| filter.keep(m)).unwrap();
        assert_eq!(kept.total, old.len(), "{case}");
        let mut replay = ScanFilter::default();
        assert!(kept.messages.iter().all(|m| replay.keep(m)), "{case}");
        let kept = scan_history_for_prs(&kept.messages);
        assert_eq!(format!("{kept:?}"), format!("{links:?}"), "{case}");
    }
    links.iter().map(|link| link.number as u32).collect()
}

#[test]
fn every_pr_link_survives_streaming_whatever_the_rollout_looks_like() {
    // Each PR of 10..20 once, interleaved with repeats of 10, padded across
    // the chunk boundaries.
    let pads = [0, 5, 6, 7, 8, 9, 63, 64, 65, 1000];
    let padded = pads.iter().enumerate().flat_map(|(i, pad)| {
        let mut lines = pr_turn(&format!("a{i}"), &format!("ca{i}"), 10 + i as u32, *pad);
        lines.extend(pr_turn(&format!("b{i}"), &format!("cb{i}"), 10, *pad));
        lines
    });
    let padded: Vec<String> = padded.collect();

    let mut text = pr_turn("t1", "c1", 5, 3);
    text.insert(2, assistant("caf\u{e9} \u{20ac}5 \u{1f600}"));
    let (crlf, lf) = (text.join("\r\n"), text.join("\n"));

    let create = |n: u32| {
        let url = format!("https://github.com/acme/repo/pull/{n}");
        let call = format!("c{n}");
        [exec(&call, "gh pr create"), exec_output(&call, &url)].join("\n")
    };
    // The status only decides the turn grouping, so an aborted turn's link
    // must still be found.
    let ends = [
        event("turn_started", "a"),
        user("one"),
        create(1),
        event("turn_complete", "a"),
        event("turn_started", "b"),
        user("two"),
        assistant("stopping"),
        create(2),
        event("turn_aborted", "b"),
        event("turn_started", "c"),
        user("three"),
    ];
    let unfinished = [
        user("orphan"),
        create(1),
        event("task_started", "open"),
        user("hi"),
        assistant("working"),
        event("task_complete", "other"),
        create(2),
    ];

    let malformed = [
        "{not json\n\n[]".into(),
        pr_turn("t1", "c1", 5, 0).join("\n"),
        r#"{"type":"response_item","payload":"oops"}"#.into(),
        r#"{"type":"event_msg"}"#.into(),
        line("turn_context", json!({"model": "m"})),
        line("event_msg", json!({"type": "token_count"})),
        pr_turn("t2", "c2", 6, 0).join("\n"),
        r#"{"type":"event_msg","payload":{"type":"task_sta"#.into(),
    ];

    let meta = json!({"id":"child","session_id":"parent","forked_from_id":"parent","agent_path":"/root/c"});
    let handoff = json!({"type":"agent_message","author":"/root","recipient":"/root/c"});
    let orphan = [
        line("session_meta", meta),
        pr_turn("p1", "pc1", 90, 0).join("\n"),
    ]
    .join("\n");
    let own = pr_turn("c1", "cc1", 91, 0).join("\n");
    let fork = [orphan.clone(), line("response_item", handoff), own];

    for (name, raw, expected) in [
        (
            "chunk boundaries and repeats",
            padded.join("\n"),
            (10..20).collect(),
        ),
        ("crlf", format!("{crlf}\r\n"), vec![5]),
        ("crlf, trailing blanks", format!("{crlf}\n\n\n"), vec![5]),
        ("crlf, leading blank", format!("\n{crlf}"), vec![5]),
        ("crlf, torn final newline", format!("{crlf}\r"), vec![5]),
        ("no final newline", lf, vec![5]),
        ("turn ends", ends.join("\n"), vec![1, 2]),
        ("unfinished turns", unfinished.join("\n"), vec![1, 2]),
        ("malformed lines", malformed.join("\n"), vec![5, 6]),
        ("fork", fork.join("\n"), vec![91]),
        // A fork without its handoff keeps every line.
        ("fork without handoff", orphan, vec![90]),
        ("empty", String::new(), vec![]),
        ("blank", "\n\n   ".into(), vec![]),
    ] {
        assert_eq!(assert_parity(name, &raw), expected, "{name}");
    }
}

#[tokio::test]
async fn a_rollout_without_prs_is_empty_but_one_that_cannot_be_read_is_missing() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("rollout-t.jsonl");
    let deps = RolloutReaderDeps {
        sessions_root: Some(root.path().to_path_buf()),
    };
    let pr = pr_turn("t1", "c1", 8, 2).join("\n").into_bytes();
    let invalid_utf8 = [&pr[..], b"\n\xff\xfe\n", &pr[..]].concat();
    for (name, raw, expected) in [
        ("one PR", pr, Some(1)),
        ("no PRs", no_pr_turn("t2", "c2").join("\n").into(), Some(0)),
        ("empty", Vec::new(), None),
        ("invalid UTF-8", invalid_utf8, None),
    ] {
        std::fs::write(&path, raw).unwrap();
        let messages = read_rollout_history(path.to_str().unwrap(), "t", Some(&deps)).await;
        let links = messages.as_deref().map(|m| scan_history_for_prs(m).len());
        assert_eq!(links, expected, "{name}");
        assert_eq!(messages.is_some_and(|m| m.is_empty()), links == Some(0));
    }
}

#[test]
fn convert_rollout_steer_keeps_turn_membership_and_delivery_identity() {
    let sent = |text: &str| {
        line(
            "event_msg",
            json!({"type":"user_message","message":text,"client_id":format!("{text}-id")}),
        )
    };
    let prompt = json!([{"type":"input_text","text":"initial"}]);
    let raw = [
        event("task_started", "first"),
        sent("initial"),
        line(
            "response_item",
            json!({"type":"message","role":"user","content":prompt}),
        ),
        assistant("working"),
        sent("steer"),
        assistant("done"),
        event("task_complete", "first"),
        event("task_started", "second"),
        sent("next"),
    ]
    .join("\n");
    assert_parity("steer", &raw);
    let messages = stream(raw.as_bytes(), 16, &mut |_| true).unwrap().messages;
    let metadata = messages.iter().filter_map(|m| m.metadata.as_ref());
    let users: Vec<_> = metadata
        .filter_map(|m| Some((m.get("providerInputUuid")?, m.get("steered"))))
        .collect();
    assert_eq!(
        users,
        [
            (&json!("initial-id"), None),
            (&json!("steer-id"), Some(&json!(true))),
            (&json!("next-id"), None),
        ]
    );
}

#[path = "rollout_turns_bench.rs"]
mod bench;
#[path = "rollout_turns_fixtures.rs"]
mod fixtures;
