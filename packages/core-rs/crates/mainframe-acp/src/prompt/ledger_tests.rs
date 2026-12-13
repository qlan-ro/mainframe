use super::*;

/// An attempt: (connection, request id).
type Attempt = (u8, i64);

fn admit(ledger: &mut PromptLedger<Attempt>, key: Option<&str>, attempt: Attempt) -> SubmissionId {
    match ledger.claim("s1", key, attempt) {
        Claim::Admit(id) => id,
        other => panic!("expected a new submission, got {other:?}"),
    }
}

#[test]
fn attempts_with_one_key_share_one_submission_and_its_message() {
    let mut ledger = PromptLedger::default();
    let id = admit(&mut ledger, Some("k"), (1, 1));
    assert_eq!(ledger.claim("s1", Some("k"), (2, 7)), Claim::Joined);

    let settled = ledger.settle("s1", id, Some("m1"));
    assert_eq!(settled.waiters, vec![(1, 1), (2, 7)]);
    assert_eq!(
        ledger.claim("s1", Some("k"), (1, 2)),
        Claim::Inserted {
            message_id: "m1".into(),
            waiter: (1, 2),
        }
    );
}

#[test]
fn only_a_matching_key_in_the_same_session_coalesces() {
    let mut ledger = PromptLedger::default();
    let keyed = admit(&mut ledger, Some("k"), (1, 1));
    for (session, key) in [("s1", Some("other")), ("s1", None), ("s2", Some("k"))] {
        assert!(matches!(ledger.claim(session, key, (1, 2)), Claim::Admit(id) if id != keyed));
    }
}

#[test]
fn an_error_leaves_the_key_unused() {
    let mut ledger = PromptLedger::default();
    let id = admit(&mut ledger, Some("k"), (1, 1));
    assert_eq!(ledger.claim("s1", Some("k"), (1, 2)), Claim::Joined);
    assert_eq!(ledger.settle("s1", id, None).waiters, vec![(1, 1), (1, 2)]);
    admit(&mut ledger, Some("k"), (1, 3));
}

#[test]
fn a_session_cancel_covers_its_connections_earlier_submissions_only() {
    let mut ledger = PromptLedger::default();
    let held = admit(&mut ledger, None, (1, 1));
    let admitting = admit(&mut ledger, None, (1, 2));
    let elsewhere = admit(&mut ledger, None, (2, 1));
    assert_eq!(ledger.held("s1", held, "m1"), None);
    assert_eq!(ledger.held("s1", elsewhere, "m0"), None);

    let reason = PromptWithdrawal::SessionCancel;
    let to_take_back = ledger.withdraw("s1", reason, |attempt| attempt.0 == 1);
    assert_eq!(to_take_back, vec!["m1".to_owned()]);
    let later = admit(&mut ledger, None, (1, 3));
    assert_eq!(ledger.withdrawal("s1", admitting), Some(reason));
    assert_eq!(ledger.withdrawal("s1", later), None);

    assert_eq!(
        ledger.held("s1", admitting, "m2"),
        Some(PromptWithdrawal::SessionCancel),
        "a prompt still being admitted is taken back once it is held"
    );
    assert_eq!(ledger.held("s1", later, "m3"), None);
    let settled = ledger.settle("s1", held, None);
    assert_eq!(settled.withdrawal, Some(PromptWithdrawal::SessionCancel));
    assert_eq!(ledger.settle("s1", elsewhere, None).withdrawal, None);
}

#[test]
fn a_request_cancel_names_one_attempt_and_withdraws_its_whole_submission() {
    let mut ledger = PromptLedger::default();
    let id = admit(&mut ledger, Some("k"), (1, 1));
    assert_eq!(ledger.claim("s1", Some("k"), (2, 1)), Claim::Joined);
    assert_eq!(ledger.withdraw_request(|attempt| *attempt == (3, 1)), None);
    assert_eq!(
        ledger.withdraw_request(|attempt| *attempt == (2, 1)),
        Some(("s1".to_owned(), None))
    );
    let settled = ledger.settle("s1", id, None);
    assert_eq!(settled.waiters, vec![(1, 1), (2, 1)]);
    assert_eq!(settled.withdrawal, Some(PromptWithdrawal::RequestCancel));
}

#[test]
fn a_closed_connection_stops_waiting_but_its_insertion_still_records_the_key() {
    let mut ledger = PromptLedger::default();
    let id = admit(&mut ledger, Some("k"), (1, 1));
    ledger.drop_waiters(|attempt| attempt.0 == 1);
    assert!(ledger.settle("s1", id, Some("m1")).waiters.is_empty());
    assert!(matches!(
        ledger.claim("s1", Some("k"), (2, 1)),
        Claim::Inserted { message_id, .. } if message_id == "m1"
    ));
}
