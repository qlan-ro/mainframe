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

/// A Stop covers the session's earlier submissions from every device, even
/// one whose sender went away, and nothing later or in another session.
#[test]
fn a_session_stop_covers_every_earlier_submission_of_that_session_only() {
    let mut ledger = PromptLedger::default();
    let held = admit(&mut ledger, None, (1, 1));
    let admitting = admit(&mut ledger, None, (1, 2));
    let elsewhere = admit(&mut ledger, None, (2, 1));
    let orphaned = admit(&mut ledger, Some("k"), (3, 1));
    let Claim::Admit(other_session) = ledger.claim("s2", None, (1, 9)) else {
        panic!("a new submission in another session");
    };
    assert_eq!(ledger.held("s1", held, "m1"), None);
    assert_eq!(ledger.held("s1", elsewhere, "m0"), None);
    ledger.drop_waiters(|attempt| attempt.0 == 3);

    let closing = |waiters: &[Attempt]| {
        if waiters.iter().any(|attempt| attempt.0 == 1) {
            PromptWithdrawal::Closed
        } else {
            PromptWithdrawal::SessionCancel
        }
    };
    let to_take_back = ledger.withdraw_session("s1", closing);
    assert_eq!(to_take_back, vec!["m1".to_owned(), "m0".to_owned()]);
    let later = admit(&mut ledger, None, (1, 3));
    assert_eq!(
        ledger.withdrawal("s1", admitting),
        Some(PromptWithdrawal::Closed)
    );
    assert_eq!(
        ledger.withdrawal("s1", orphaned),
        Some(PromptWithdrawal::SessionCancel)
    );
    assert_eq!(ledger.withdrawal("s1", later), None);
    assert_eq!(ledger.withdrawal("s2", other_session), None);

    assert_eq!(
        ledger.held("s1", admitting, "m2"),
        Some(TakeBack::Withdraw),
        "a prompt still being admitted is taken back once it is held"
    );
    assert_eq!(ledger.held("s1", later, "m3"), None);
    let settled = ledger.settle("s1", elsewhere, None);
    assert_eq!(settled.withdrawal, Some(PromptWithdrawal::SessionCancel));
    let cancel = |_: &[Attempt]| PromptWithdrawal::SessionCancel;
    ledger.withdraw_session("s1", cancel);
    assert_eq!(
        ledger.settle("s1", held, None).withdrawal,
        Some(PromptWithdrawal::Closed),
        "the first withdrawal decides the answer"
    );
}

/// A withdrawal decides as it is carried out: back to whoever still waits,
/// else parked. An attempt with a parked key takes the message back once,
/// and every attempt joined to it gets the withdrawal.
#[test]
fn a_withdrawal_nobody_waits_on_parks_the_prompt_until_its_key_returns() {
    let mut ledger = PromptLedger::default();
    let orphaned = admit(&mut ledger, Some("k"), (1, 1));
    let watched = admit(&mut ledger, None, (2, 1));
    let admitting = admit(&mut ledger, None, (3, 1));
    ledger.held("s1", orphaned, "m1");
    ledger.held("s1", watched, "m2");
    let cancel = |_: &[Attempt]| PromptWithdrawal::SessionCancel;
    assert_eq!(ledger.withdraw_session("s1", cancel), ["m1", "m2"]);
    ledger.drop_waiters(|attempt| attempt.0 != 2);

    assert_eq!(ledger.take_back("s1", "m1"), Some(TakeBack::Park));
    assert_eq!(ledger.take_back("s1", "m2"), Some(TakeBack::Withdraw));
    assert_eq!(ledger.held("s1", admitting, "m3"), Some(TakeBack::Park));
    assert_eq!(ledger.take_back("s1", "m9"), None);
    let rejoined = Claim::Rejoined {
        message_id: "m1".into(),
    };
    assert_eq!(ledger.claim("s1", Some("k"), (1, 2)), rejoined);
    assert_eq!(ledger.claim("s1", Some("k"), (4, 1)), Claim::Joined);
    assert_eq!(ledger.take_back("s1", "m1"), Some(TakeBack::Withdraw));
    let settled = ledger.settle("s1", orphaned, None);
    assert_eq!(settled.waiters, vec![(1, 2), (4, 1)]);
    assert_eq!(settled.withdrawal, Some(PromptWithdrawal::SessionCancel));
}

/// A deleted session's ledger goes, keys included, once its pending
/// attempts are answered.
#[test]
fn a_released_session_still_answers_what_is_pending() {
    let mut ledger = PromptLedger::default();
    let inserted = admit(&mut ledger, Some("old"), (1, 1));
    ledger.settle("s1", inserted, Some("m1"));
    let withdrawn = admit(&mut ledger, Some("k"), (1, 2));
    let late = admit(&mut ledger, Some("late"), (1, 3));
    ledger.release_session("s1");
    assert_eq!(ledger.settle("s1", withdrawn, None).waiters, vec![(1, 2)]);
    assert_eq!(ledger.settle("s1", late, Some("m2")).waiters, vec![(1, 3)]);
    assert!(ledger.sessions.is_empty(), "the dead session stayed");
    for key in ["old", "late"] {
        assert!(matches!(
            ledger.claim("s1", Some(key), (1, 4)),
            Claim::Admit(_)
        ));
    }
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
