use super::*;

#[test]
fn a_fork_carries_one_marker_after_its_parents_title() {
    for (parent, expected) in [
        (None, "Untitled (fork)"),
        (Some("   "), "Untitled (fork)"),
        (Some("Fix the flaky test"), "Fix the flaky test (fork)"),
        (
            Some("Fix the flaky test (fork)"),
            "Fix the flaky test (fork)",
        ),
    ] {
        assert_eq!(fork_title(parent), expected, "{parent:?}");
    }
}

#[test]
fn every_error_has_its_contract_status_and_names_its_reason() {
    use ForkChatError::*;
    let codex = || "Codex".to_string();
    for (status, errors) in [
        (
            StatusKind::NotFound,
            vec![NotFound("c1".into()), MessageNotFound],
        ),
        (StatusKind::BadRequest, vec![NotAUserMessage]),
        (
            StatusKind::Unprocessable,
            vec![
                Unsupported(codex()),
                UnavailableWithReason("old CLI".into()),
            ],
        ),
        (
            StatusKind::Conflict,
            vec![
                Temporary,
                NoProject,
                NothingToForkYet,
                TranscriptMissing,
                DirectoryMissing,
                TurnInFlight,
                MessageNotSent,
                NothingBeforeMessage,
                BeforeProviderSwitch(codex()),
                BeforeContextReset,
                ForkPointUnresolved("gone".into()),
            ],
        ),
        (
            StatusKind::Internal,
            vec![
                PinFailed("boom".into()),
                InsertFailed(SeamError::msg("boom")),
            ],
        ),
    ] {
        for error in errors {
            assert_eq!(error.status_kind(), status, "{error:?}");
        }
    }
    for (error, toast) in [
        (
            Unsupported(codex()),
            "Forking isn't available for Codex sessions yet",
        ),
        (UnavailableWithReason("old CLI".into()), "old CLI"),
        (NothingToForkYet, "Nothing to fork yet"),
        (
            BeforeProviderSwitch(codex()),
            "Can't fork from before the switch to Codex",
        ),
    ] {
        assert_eq!(error.to_string(), toast);
    }
}
