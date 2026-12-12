use super::*;

#[test]
fn a_chat_without_its_own_transcript_goes_back_to_its_fork_source() {
    let source = ForkSource {
        source_session_id: "parent".into(),
        resume_path: None,
        last_turn_id: Some("turn-1".into()),
    };
    let fork = || ThreadTarget::Fork {
        source_id: "parent".into(),
        last_turn_id: Some("turn-1".into()),
    };
    let own = || ThreadTarget::Resume("own".into());
    for (own_id, own_transcript, source, expected) in [
        (Some("own"), false, None, own()),
        (Some("own"), true, Some(&source), own()),
        (Some("own"), false, Some(&source), fork()),
        (None, false, Some(&source), fork()),
        (None, false, None, ThreadTarget::Start),
    ] {
        let target = resolve_thread_target(own_id, own_transcript, source);
        let case = format!("{own_id:?} {own_transcript} {source:?}");
        assert_eq!(target, expected, "{case}");
    }
}

#[test]
fn fork_supported_below_at_and_above_the_floor() {
    for version in ["0.143.0", "0.155.1", "0.143.0-beta"] {
        assert!(fork_supported(version), "{version}");
    }
    for version in ["0.142.9", "", "not-a-version", "0.143"] {
        assert!(!fork_supported(version), "{version:?}");
    }
}
