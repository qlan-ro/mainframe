//! The refusal table: each row's status and message, in order.

use mainframe_types::adapter::{AdapterCapabilities, AdapterInfo, AdapterModel};
use mainframe_types::background_task::{
    BackgroundActivityTask, BackgroundWorkKind, derive_background_activity,
};
use mainframe_types::chat::{Chat, DisplayStatus, ProcessState};
use mainframe_types::http_status::{HttpStatus, StatusKind};
use mainframe_types::seam_error::SeamError;

use crate::segments::switch_rules::{SwitchCheck, SwitchError, check_switch_allowed};

fn codex(installed: bool) -> AdapterInfo {
    AdapterInfo {
        id: "codex".into(),
        name: "Codex".into(),
        description: String::new(),
        installed,
        version: None,
        models: vec![
            serde_json::from_value::<AdapterModel>(serde_json::json!({
                "id": "codex-pro", "label": "Pro", "contextWindow": 200000
            }))
            .unwrap(),
        ],
        models_revision: None,
        catalog_source: None,
        capabilities: AdapterCapabilities {
            plan_mode: true,
            no_persistence: true,
            fork: true,
            ..AdapterCapabilities::default()
        },
        fork_unavailable_reason: None,
        executable_source: None,
    }
}

fn check(
    chat: &Chat,
    target: Option<&AdapterInfo>,
    model: Option<&str>,
    queued: usize,
) -> Result<(), SwitchError> {
    check_switch_allowed(&SwitchCheck {
        chat,
        target_id: "codex",
        target,
        model,
        queued,
        session_works: false,
        scheduled: &[],
        from_name: "Claude",
    })
}

#[test]
fn work_only_the_session_knows_and_timers_hold_a_switch() {
    let (chat, codex) = (idle_chat(), codex(true));
    let check = |session_works, scheduled| {
        check_switch_allowed(&SwitchCheck {
            chat: &chat,
            target_id: "codex",
            target: Some(&codex),
            model: None,
            queued: 0,
            session_works,
            scheduled,
            from_name: "Claude",
        })
    };
    assert!(matches!(
        check(true, &[]),
        Err(SwitchError::BackgroundWork(_))
    ));
    let err = check(false, &["Check the build".into(), "Watch the queue".into()]).unwrap_err();
    assert_eq!(
        (err.status_kind(), err.to_string()),
        (
            StatusKind::Conflict,
            "Claude has work scheduled in this session, and switching ends it: Check the build; Watch the queue"
                .to_string()
        )
    );
}

fn running(recovered: Option<bool>) -> BackgroundActivityTask {
    BackgroundActivityTask {
        id: "b-1".into(),
        kind: BackgroundWorkKind::Bash,
        description: "dev server".into(),
        started_at: 1000,
        recovered,
        workflow_name: None,
        run_id: None,
        server: None,
    }
}

fn idle_chat() -> Chat {
    crate::test_support::test_chat("chat_1")
}

#[test]
fn an_idle_chat_may_switch() {
    assert!(check(&idle_chat(), Some(&codex(true)), Some("codex-pro"), 0).is_ok());
    assert!(check(&idle_chat(), Some(&codex(true)), Some("default"), 0).is_ok());
}

#[test]
fn a_command_from_before_a_restart_does_not_block_a_switch() {
    let mut chat = idle_chat();
    chat.background_activity = derive_background_activity(&[running(Some(true))]);
    assert!(check(&chat, Some(&codex(true)), None, 0).is_ok());

    chat.background_activity = derive_background_activity(&[running(Some(true)), running(None)]);
    assert!(matches!(
        check(&chat, Some(&codex(true)), None, 0),
        Err(SwitchError::BackgroundWork(_))
    ));
}

#[test]
fn refusals_come_in_table_order_with_their_status_and_copy() {
    let mut chat = idle_chat();
    chat.temporary = true;
    chat.parent_chat_id = Some(Some("parent".into()));
    chat.process_state = Some(Some(ProcessState::Working));

    let err = check(&chat, None, None, 3).unwrap_err();
    assert_eq!(
        (err.status_kind(), err.to_string()),
        (
            StatusKind::Unprocessable,
            "codex isn't installed".to_string()
        )
    );
    let err = check(&chat, Some(&codex(false)), None, 3).unwrap_err();
    assert_eq!(err.to_string(), "Codex isn't installed");
    let err = check(&chat, Some(&codex(true)), Some("unlisted-model"), 3).unwrap_err();
    assert_eq!(
        (err.status_kind(), err.to_string()),
        (
            StatusKind::Unprocessable,
            "unlisted-model isn't a Codex model".to_string()
        )
    );
    let err = check(&chat, Some(&codex(true)), None, 3).unwrap_err();
    assert_eq!(
        (err.status_kind(), err.to_string()),
        (
            StatusKind::Conflict,
            "Side chats keep their parent's provider".to_string()
        )
    );
    chat.parent_chat_id = None;
    let err = check(&chat, Some(&codex(true)), None, 3).unwrap_err();
    assert_eq!(err.to_string(), "Temporary sessions can't switch providers");
    chat.temporary = false;
    let err = check(&chat, Some(&codex(true)), None, 3).unwrap_err();
    assert_eq!(
        err.to_string(),
        "Wait for the current turn to finish or interrupt it"
    );
    chat.process_state = None;
    chat.display_status = Some(DisplayStatus::Waiting);
    assert!(matches!(
        check(&chat, Some(&codex(true)), None, 3),
        Err(SwitchError::TurnInFlight)
    ));
    chat.display_status = None;
    let err = check(&chat, Some(&codex(true)), None, 3).unwrap_err();
    assert_eq!(
        err.to_string(),
        "Send or cancel queued messages before switching providers"
    );
    chat.background_activity = derive_background_activity(&[running(None)]);
    let err = check(&chat, Some(&codex(true)), None, 0).unwrap_err();
    assert_eq!(
        (err.status_kind(), err.to_string()),
        (
            StatusKind::Conflict,
            "Claude is still running background agents or commands, and switching would end them. \
             Wait for them to finish, or press Stop, then switch."
                .to_string()
        )
    );
}

#[test]
fn not_found_and_failures_map_to_404_and_500() {
    assert_eq!(
        SwitchError::NotFound("c".into()).status_kind(),
        StatusKind::NotFound
    );
    assert_eq!(
        SwitchError::NotFound("c".into()).to_string(),
        "Session c not found"
    );
    let failures = [
        (
            SwitchError::Unavailable,
            "Provider switching is unavailable",
        ),
        (
            SwitchError::UnsentFork,
            "Couldn't switch this fork before its first message",
        ),
        (
            SwitchError::NoActiveSegment("c".into()),
            "Chat c has no active segment",
        ),
        (SwitchError::Store(SeamError::msg("locked")), "locked"),
    ];
    for (error, text) in failures {
        assert_eq!(
            (error.status_kind(), error.to_string()),
            (StatusKind::Internal, text.to_string())
        );
    }
}
