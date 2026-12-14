//! A Stop that keeps some requests: what it took goes back where it waited
//! when it fails, and a kept request it moved to the front is handed back,
//! once, to be raised.

use super::cancel_tests::request;
use super::*;

fn queued(ids: &[&str]) -> PermissionManager {
    let mut manager = PermissionManager::new();
    for id in ids {
        manager.enqueue("chat-1", request(id));
    }
    manager
}

fn ids(manager: &PermissionManager) -> Vec<String> {
    let pending = manager.pending("chat-1").into_iter();
    pending.map(|request| request.request_id).collect()
}

fn taking(ids: &'static [&'static str]) -> impl Fn(&ControlRequest) -> bool {
    |request| ids.contains(&request.request_id.as_str())
}

#[test]
fn a_failed_stop_puts_what_it_took_back_where_it_waited() {
    let mut manager = queued(&["bg1", "fg1", "bg2", "fg2"]);
    let taken = manager.withdraw("chat-1", taking(&["fg1", "fg2"]));
    assert_eq!(ids(&manager), ["bg1", "bg2"]);
    manager.enqueue("chat-1", request("later"));
    assert_eq!(manager.restore("chat-1", taken), None);
    assert_eq!(ids(&manager), ["bg1", "fg1", "bg2", "fg2", "later"]);
}

type End = fn(&mut PermissionManager, Withdrawal) -> Option<ControlRequest>;

struct Case {
    name: &'static str,
    queue: &'static [&'static str],
    end: End,
    raised: Option<&'static str>,
    left: &'static [&'static str],
}

fn worked(manager: &mut PermissionManager, taken: Withdrawal) -> Option<ControlRequest> {
    manager.settle("chat-1", taken).1
}

fn failed(manager: &mut PermissionManager, taken: Withdrawal) -> Option<ControlRequest> {
    manager.restore("chat-1", taken)
}

fn failed_after_a_cli_cancel(
    manager: &mut PermissionManager,
    taken: Withdrawal,
) -> Option<ControlRequest> {
    manager.cancel("chat-1", "fg1");
    manager.restore("chat-1", taken)
}

fn worked_after_the_kept_one_went(
    manager: &mut PermissionManager,
    taken: Withdrawal,
) -> Option<ControlRequest> {
    manager.cancel("chat-1", "bg1");
    manager.settle("chat-1", taken).1
}

const CASES: [Case; 5] = [
    Case {
        name: "the stop works",
        queue: &["fg1", "bg1"],
        end: worked,
        raised: Some("bg1"),
        left: &["bg1"],
    },
    Case {
        name: "the front was kept",
        queue: &["bg1", "fg1"],
        end: worked,
        raised: None,
        left: &["bg1"],
    },
    Case {
        name: "the stop fails",
        queue: &["fg1", "bg1"],
        end: failed,
        raised: None,
        left: &["fg1", "bg1"],
    },
    Case {
        name: "the CLI cancels the taken front, then the stop fails",
        queue: &["fg1", "bg1"],
        end: failed_after_a_cli_cancel,
        raised: Some("bg1"),
        left: &["bg1"],
    },
    Case {
        name: "the CLI cancels the kept request, then the stop works",
        queue: &["fg1", "bg1"],
        end: worked_after_the_kept_one_went,
        raised: None,
        left: &[],
    },
];

#[test]
fn a_kept_request_the_stop_moved_to_the_front_is_raised_once() {
    for case in CASES {
        let mut manager = queued(case.queue);
        let taken = manager.withdraw("chat-1", taking(&["fg1"]));
        let raised = (case.end)(&mut manager, taken).map(|request| request.request_id);
        assert_eq!(raised.as_deref(), case.raised, "{}", case.name);
        assert_eq!(ids(&manager), case.left, "{}", case.name);
    }
}
