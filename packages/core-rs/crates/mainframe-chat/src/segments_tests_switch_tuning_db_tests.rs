//! A returning switch's partial tuning and its model, from the wire request
//! through `plan_switch` to the persisted rows.

use mainframe_db::DatabaseManager;
use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::{NewChat, SessionTuning};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::segment::{SegmentResultDelta, SwitchCommit, SwitchProviderRequest};

use crate::segments::divider::build_marker;
use crate::segments::switch_plan::{SwitchPlanInput, plan_switch};

fn plan(
    db: &DatabaseManager,
    chat_id: &str,
    req: &SwitchProviderRequest,
    id: &str,
) -> SwitchCommit {
    let chat = db.chats.get(chat_id).unwrap().unwrap();
    let layout = db.segments.layout(chat_id).unwrap();
    plan_switch(&SwitchPlanInput {
        chat: &chat,
        layout: &layout,
        target_adapter: &req.adapter_id,
        requested_model: req.model.as_deref(),
        requested_tuning: req.tuning.as_ref(),
        default_model: None,
        target_capabilities: Default::default(),
        now: "2026-12-14T10:00:00Z",
        new_segment_id: &format!("seg_{id}"),
        new_native_id: &format!("ns_{id}"),
    })
    .unwrap()
}

fn claude_chat(patch: &ChatPatch) -> (DatabaseManager, String) {
    let db = DatabaseManager::open(std::path::Path::new(":memory:")).unwrap();
    let project_id = db.projects.create("/project", None).unwrap().id;
    let chat = db
        .chats
        .create(&NewChat {
            project_id,
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .unwrap();
    db.chats.update(&chat.id, patch).unwrap();
    (db, chat.id)
}

#[test]
fn returning_with_an_effort_only_request_keeps_the_other_persisted_tuning() {
    let (db, chat_id) = claude_chat(&ChatPatch {
        vendor_session_id: Some("c-1".into()),
        tuning: SessionTuning {
            effort: Some(Some(EffortLevel::Low)),
            fast: Some(Some(true)),
            ultracode: Some(Some(true)),
            adaptive_thinking: Some(Some(true)),
        },
        ..Default::default()
    });
    let away: SwitchProviderRequest = serde_json::from_str(r#"{"adapterId":"codex"}"#).unwrap();
    db.segments
        .commit_switch(&plan(&db, &chat_id, &away, "away"))
        .unwrap();

    let back: SwitchProviderRequest =
        serde_json::from_str(r#"{"adapterId":"claude","tuning":{"effort":"high"}}"#).unwrap();
    db.segments
        .commit_switch(&plan(&db, &chat_id, &back, "back"))
        .unwrap();

    let t = db.chats.get(&chat_id).unwrap().unwrap().tuning;
    assert_eq!(
        (
            t.effort.flatten(),
            t.fast.flatten(),
            t.ultracode.flatten(),
            t.adaptive_thinking.flatten()
        ),
        (Some(EffortLevel::High), Some(true), Some(true), Some(true))
    );
}

#[test]
fn returning_on_another_model_names_that_model_in_the_divider() {
    let (db, chat_id) = claude_chat(&ChatPatch {
        vendor_session_id: Some("c-1".into()),
        model: Some("opus".into()),
        ..Default::default()
    });
    let switch = |adapter: &str, model: &str, id: &str| {
        let request = SwitchProviderRequest {
            adapter_id: adapter.into(),
            model: Some(model.into()),
            tuning: None,
            end_scheduled: false,
        };
        let commit = plan(&db, &chat_id, &request, id);
        db.segments.commit_switch(&commit).unwrap()
    };
    switch("codex", "codex-pro", "away");
    db.segments
        .add_result(&chat_id, &SegmentResultDelta::default())
        .unwrap();

    let layout = switch("claude", "sonnet", "back");

    let marker = build_marker(&layout, "seg_back", &str::to_string).unwrap();
    assert!(marker.resumed);
    assert_eq!(marker.to_model.as_deref(), Some("sonnet"));
}
