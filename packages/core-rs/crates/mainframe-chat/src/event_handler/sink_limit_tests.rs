use super::super::tests::{Harness, cell};
use super::*;
use mainframe_types::chat::ProcessState;

const HOUR: i64 = 3_600_000;

fn at_limit(resets_at: i64) -> SessionResult {
    SessionResult {
        cut_off: Some(CutOff::Limit {
            resets_at: Some(resets_at),
        }),
        total_cost_usd: None,
        usage: None,
        context_tokens: None,
        subtype: Some("success".into()),
        result: Some("You've hit your limit".into()),
        is_error: Some(true),
    }
}

#[tokio::test(start_paused = true)]
async fn every_chat_one_limit_stops_shares_one_push() {
    let harness = Harness::new(cell(ProcessState::Working, None));
    *harness.deps.push.session_error.lock_recover() = true;
    for id in ["c2", "c3", "c4"] {
        let other = cell(ProcessState::Working, None);
        other.lock_recover().chat.id = id.into();
        harness.shared.active_chats.insert(id.into(), other);
    }
    let stop = |id: &str, resets_at| harness.sink(id).on_result(at_limit(resets_at));
    let after_the_wait = || async {
        // The first yield starts the wait, the last one lets the push out.
        tokio::task::yield_now().await;
        tokio::time::advance(NOTICE_WAIT).await;
        tokio::task::yield_now().await;
        let pushes = harness.deps.push.pushes().into_iter();
        pushes
            .map(|push| (push.title, push.body))
            .collect::<Vec<_>>()
    };
    let resets_at = now_ms() + HOUR;

    stop("c1", resets_at);
    stop("c2", resets_at);
    assert!(harness.deps.push.pushes().is_empty());
    let pushes = after_the_wait().await;
    let [(title, body)] = &pushes[..] else {
        panic!("expected one push: {pushes:?}");
    };
    assert!(title.ends_with("’s limit is reached"), "{title}");
    let expected = "2 sessions stopped. It resets at ";
    assert!(body.starts_with(expected), "{body}");

    stop("c3", resets_at);
    assert_eq!(after_the_wait().await.len(), 1);

    stop("c4", resets_at + 5 * HOUR);
    let pushes = after_the_wait().await;
    assert_eq!(pushes.len(), 2);
    assert!(pushes[1].1.starts_with("1 session stopped. "), "{pushes:?}");
}

#[tokio::test(start_paused = true)]
async fn a_step_the_limit_stops_is_told_by_its_run_and_does_not_go_on_by_itself() {
    for in_step in [true, false] {
        let harness = Harness::new(cell(ProcessState::Working, None));
        *harness.deps.push.session_error.lock_recover() = true;
        if in_step {
            harness.shared.automation_steps.insert("c1".into(), ());
        }
        let resets_at = now_ms() + HOUR;
        harness.sink("c1").on_result(at_limit(resets_at));

        let chat = harness.shared.chat_or_db("c1").unwrap();
        let stopped = StoppedBy::Limit {
            resets_at: Some(resets_at),
            waits_for_you: in_step,
        };
        assert_eq!(chat.stopped_by, Some(stopped));
        // The first yield starts the wait, the last one lets the push out.
        tokio::task::yield_now().await;
        tokio::time::advance(NOTICE_WAIT).await;
        tokio::task::yield_now().await;
        let pushes = harness.deps.push.pushes().len();
        assert_eq!(pushes, usize::from(!in_step), "in a step: {in_step}");
    }
}
