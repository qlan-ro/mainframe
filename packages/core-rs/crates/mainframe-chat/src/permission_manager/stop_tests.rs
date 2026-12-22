//! A Stop that keeps some requests: what it took goes back where it waited
//! when it fails, and stays shown until it is settled, so nothing it held is
//! shown twice.

use super::cancel_tests::request;
use super::*;

fn queued(ids: &[&str]) -> PermissionManager {
    let mut manager = PermissionManager::new();
    for id in ids {
        manager.enqueue("chat-1", request(id));
        manager.mark_raised("chat-1", id);
    }
    manager
}

fn ids(requests: Vec<ControlRequest>) -> Vec<String> {
    requests
        .into_iter()
        .map(|request| request.request_id)
        .collect()
}

fn taking(ids: &'static [&'static str]) -> impl Fn(&ControlRequest) -> bool {
    |request| ids.contains(&request.request_id.as_str())
}

#[test]
fn a_failed_stop_puts_what_it_took_back_where_it_waited() {
    let mut manager = queued(&["bg1", "fg1", "bg2", "fg2"]);
    let taken = manager.withdraw("chat-1", taking(&["fg1", "fg2"]));
    assert_eq!(ids(manager.pending("chat-1")), ["bg1", "bg2"]);
    manager.enqueue("chat-1", request("later"));
    manager.restore("chat-1", taken);
    let order = ["bg1", "fg1", "bg2", "fg2", "later"];
    assert_eq!(ids(manager.pending("chat-1")), order);
}

type End = fn(&mut PermissionManager, Withdrawal) -> Vec<String>;

struct Case {
    name: &'static str,
    end: End,
    settled: &'static [&'static str],
    shown: &'static [&'static str],
}

fn worked(manager: &mut PermissionManager, taken: Withdrawal) -> Vec<String> {
    manager.settle("chat-1", taken)
}

fn failed(manager: &mut PermissionManager, taken: Withdrawal) -> Vec<String> {
    manager.restore("chat-1", taken);
    Vec::new()
}

fn failed_after_a_cli_cancel(manager: &mut PermissionManager, taken: Withdrawal) -> Vec<String> {
    assert_eq!(manager.cancel("chat-1", "fg1"), CancelOutcome::Held);
    failed(manager, taken)
}

fn worked_after_the_kept_one_went(
    manager: &mut PermissionManager,
    taken: Withdrawal,
) -> Vec<String> {
    assert_eq!(manager.cancel("chat-1", "bg1"), CancelOutcome::Waiting);
    worked(manager, taken)
}

const CASES: [Case; 4] = [
    Case {
        name: "the stop works",
        end: worked,
        settled: &["fg1"],
        shown: &["bg1"],
    },
    Case {
        name: "the stop fails",
        end: failed,
        settled: &[],
        shown: &["fg1", "bg1"],
    },
    Case {
        name: "the CLI cancels the taken request, then the stop fails",
        end: failed_after_a_cli_cancel,
        settled: &[],
        shown: &["bg1"],
    },
    Case {
        name: "the CLI cancels the kept request, then the stop works",
        end: worked_after_the_kept_one_went,
        settled: &["fg1"],
        shown: &[],
    },
];

#[test]
fn what_a_stop_holds_stays_shown_until_the_stop_settles_it() {
    for case in CASES {
        let mut manager = queued(&["fg1", "bg1"]);
        let taken = manager.withdraw("chat-1", taking(&["fg1"]));
        assert!(manager.is_raised("chat-1", "fg1"), "{}", case.name);
        assert!(manager.holds_stop("chat-1"), "{}", case.name);

        let settled = (case.end)(&mut manager, taken);

        assert_eq!(settled, case.settled, "{}", case.name);
        assert_eq!(ids(manager.raised("chat-1")), case.shown, "{}", case.name);
        assert_eq!(ids(manager.pending("chat-1")), case.shown, "{}", case.name);
        assert!(!manager.holds_stop("chat-1"), "{}", case.name);
        assert!(!manager.mark_raised("chat-1", "fg1"), "{}", case.name);
    }
}
