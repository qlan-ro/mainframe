//! Stop before `init`, then the CLI drops the queued prompt: the next turn,
//! started by another prompt inside the fallback window, is not the target.
use super::*;

fn cancelled(uuid: Option<&str>) -> Value {
    let mut event = json!({ "type": "command_lifecycle", "state": "cancelled" });
    if let Some(uuid) = uuid {
        event["command_uuid"] = json!(uuid);
    }
    event
}

fn answer_cancel(s: &ClaudeSession, rx: &mut mpsc::Receiver<Vec<u8>>) {
    let request = read_json(rx);
    assert_eq!(request["request"]["subtype"], "cancel_async_message");
    s.control.resolve(
        request["request_id"].as_str().unwrap(),
        Some(json!({"subtype": "success", "response": {"cancelled": true}})),
    );
}

#[derive(Clone, Copy, Debug)]
enum Confirmation {
    AnsweredInTime,
    AfterTheRequestTimedOut,
    AfterTheCallerDropped,
}

/// Writes "first", stops it before its turn, and cancels it as `confirm`
/// says; returns once the CLI has confirmed the cancellation.
async fn stop_and_cancel(
    s: &ClaudeSession,
    rx: &mut mpsc::Receiver<Vec<u8>>,
    confirm: Confirmation,
) {
    s.send_message("task".into(), Vec::new(), Some("first".into()))
        .await
        .unwrap();
    read_json(rx);
    interrupt(s).await;
    while read_json(rx)["request"]["subtype"] != "interrupt" {}
    let cancel = s.cancel_queued_message("first".into());
    match confirm {
        Confirmation::AnsweredInTime => {
            let (cancelled, ()) = tokio::join!(cancel, async { answer_cancel(s, rx) });
            assert!(cancelled.unwrap());
        }
        Confirmation::AfterTheRequestTimedOut => {
            assert!(!cancel.await.unwrap());
            answer_cancel(s, rx);
            emit(s, cancelled(Some("first")));
        }
        Confirmation::AfterTheCallerDropped => {
            assert!(
                tokio::time::timeout(Duration::from_secs(1), cancel)
                    .await
                    .is_err()
            );
            answer_cancel(s, rx);
            emit(s, cancelled(Some("first")));
        }
    }
}

#[tokio::test(start_paused = true)]
async fn cancelled_prompt_spares_the_next_turn() {
    for confirm in [
        Confirmation::AnsweredInTime,
        Confirmation::AfterTheRequestTimedOut,
        Confirmation::AfterTheCallerDropped,
    ] {
        let s = session();
        let (ctrl, mut rx) = with_stdin(&s);
        stop_and_cancel(&s, &mut rx, confirm).await;
        s.send_message("next".into(), Vec::new(), Some("second".into()))
            .await
            .unwrap();
        start_turn(&s);
        let signals = signals_after(&ctrl, 11).await;
        assert!(
            signals.is_empty(),
            "{confirm:?}: SIGINT reached the next turn: {signals:?}"
        );
    }
}

/// A cancellation naming another command leaves the stopped prompt targeted;
/// one that may name a prompt written without a uuid disarms it.
#[tokio::test(start_paused = true)]
async fn cancellation_of_another_command_keeps_the_fallback_only_when_ours_are_named() {
    let cases: [(&str, Option<&str>, Option<&str>, bool); 3] = [
        (
            "named prompt, other command",
            Some("first"),
            Some("other"),
            true,
        ),
        ("unnamed prompt, other command", None, Some("other"), false),
        ("unnamed prompt, unnamed command", None, None, false),
    ];
    for (name, prompt, cancelled_uuid, signals) in cases {
        let s = session();
        let (ctrl, _rx) = with_stdin(&s);
        s.send_message("task".into(), Vec::new(), prompt.map(str::to_owned))
            .await
            .unwrap();
        interrupt(&s).await;
        emit(&s, cancelled(cancelled_uuid));
        start_turn(&s);
        let sent = !signals_after(&ctrl, 11).await.is_empty();
        assert_eq!(sent, signals, "{name}");
    }
}
