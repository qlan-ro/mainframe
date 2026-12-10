use super::*;
use AnswerOutcome::{AlreadyResolved, Apply};

#[test]
fn only_the_first_answer_to_a_request_applies() {
    let mut gates = GateRegistry::new();
    assert_eq!(gates.claim("c1", "r1"), Apply);
    assert_eq!(
        gates.claim("c1", "r2"),
        Apply,
        "the chat's second open gate"
    );
    assert_eq!(gates.claim("c1", "r1"), AlreadyResolved, "a second client");
    assert_eq!(gates.claim("c1", "r2"), AlreadyResolved, "nor the second");
    gates.mark_resolved("c1", "r1");
    assert_eq!(gates.claim("c1", "r1"), AlreadyResolved, "a late answer");
    assert_eq!(gates.claim("c1", "r3"), Apply, "a request raised later");
    // The legacy surface resolves a gate without ever claiming it.
    gates.mark_resolved("c1", "r4");
    assert_eq!(gates.claim("c1", "r4"), AlreadyResolved, "answered there");
    assert_eq!(gates.claim("c2", "r4"), Apply, "another chat's request");
}

#[test]
fn a_released_claim_alone_may_be_answered_again() {
    let mut gates = GateRegistry::new();
    gates.claim("c1", "r1");
    gates.claim("c1", "r2");
    gates.release("c1", "r1");
    assert_eq!(gates.claim("c1", "r1"), Apply, "its answer failed");
    assert_eq!(gates.claim("c1", "r2"), AlreadyResolved, "not released");
    gates.release("c1", "never claimed");
    assert_eq!(gates.claim("c1", "r1"), AlreadyResolved, "still claimed");
    gates.mark_resolved("c1", "r1");
    gates.release("c1", "r1");
    assert_eq!(gates.claim("c1", "r1"), AlreadyResolved, "resolved");
}

#[test]
fn a_chat_remembers_its_last_resolutions_until_it_is_forgotten() {
    let mut gates = GateRegistry::new();
    for i in 0..40 {
        gates.mark_resolved("c1", &format!("r{i}"));
    }
    assert_eq!(gates.claim("c1", "r0"), Apply, "past the bound");
    assert_eq!(gates.claim("c1", "r39"), AlreadyResolved);
    gates.forget_chat("c1");
    for request in ["r0", "r39"] {
        assert_eq!(gates.claim("c1", request), Apply, "{request}");
    }
}
