//! Daemon and client event shapes with no captured fixture; the expected JSON
//! below is the ratified wire shape.

use serde_json::{Value, json};

use super::round_trip;
use mainframe_types::automation::{
    AutomationCompletedStatus, AutomationFormField, AutomationFormFieldType,
    AutomationInteractionStatus, AutomationInteractionSummary, AutomationNotificationLinks,
    AutomationRunStatus, AutomationRunSummary, AutomationRunTrigger, AutomationShowWhen,
    AutomationTriggerKind,
};
use mainframe_types::events::{
    ChatNotificationKind, ChatNotificationLevel, ClientEvent, DaemonEvent, NotificationLinks,
};

fn interaction() -> AutomationInteractionSummary {
    AutomationInteractionSummary {
        id: "int_1".into(),
        run_id: "run_1".into(),
        step_ref: "ask#0".into(),
        title: "Daily check-in".into(),
        fields: vec![AutomationFormField {
            key: "mood".into(),
            field_type: AutomationFormFieldType::Choice,
            label: None,
            options: Some(vec!["good".into(), "bad".into()]),
            required: None,
            show_when: Some(AutomationShowWhen {
                key: "action".into(),
                equals: "log".into(),
            }),
        }],
        status: AutomationInteractionStatus::Pending,
        created_at: 2,
        resolved_at: None,
    }
}

fn chat_notification(kind: Option<ChatNotificationKind>) -> DaemonEvent {
    DaemonEvent::ChatNotification {
        chat_id: "chat_1".into(),
        title: "T".into(),
        body: "B".into(),
        level: ChatNotificationLevel::Success,
        kind,
    }
}

fn notification(links: Option<NotificationLinks>) -> DaemonEvent {
    DaemonEvent::NotificationCreated {
        title: "#12 lane".into(),
        body: "→ pipeline:qa".into(),
        links,
    }
}

fn cases() -> Vec<(&'static str, DaemonEvent, Value)> {
    let run = AutomationRunSummary {
        late: None,
        id: "run_1".into(),
        automation_id: "auto_1".into(),
        status: AutomationRunStatus::Waiting,
        trigger: AutomationRunTrigger {
            kind: AutomationTriggerKind::Schedule,
            tokens: None,
        },
        started_at: 1,
        finished_at: None,
        error: None,
    };
    let links = NotificationLinks {
        chat_ids: vec!["chat_1".into()],
    };
    vec![
        (
            "run updated",
            DaemonEvent::AutomationRunUpdated { run },
            json!({"type": "automation.run.updated", "run": {"id": "run_1", "automationId": "auto_1",
                "status": "waiting", "trigger": { "kind": "schedule" }, "startedAt": 1,
                "finishedAt": null, "error": null}}),
        ),
        (
            "interaction created",
            DaemonEvent::AutomationInteractionCreated {
                interaction: interaction(),
            },
            json!({"type": "automation.interaction.created", "interaction": {"id": "int_1",
                "runId": "run_1", "stepRef": "ask#0", "title": "Daily check-in",
                "fields": [{"key": "mood", "type": "choice", "options": ["good", "bad"],
                    "showWhen": { "key": "action", "equals": "log" }}],
                "status": "pending", "createdAt": 2, "resolvedAt": null}}),
        ),
        (
            "interaction resolved",
            DaemonEvent::AutomationInteractionResolved {
                interaction_id: "int_1".into(),
                run_id: "run_1".into(),
            },
            json!({"type": "automation.interaction.resolved", "interactionId": "int_1", "runId": "run_1"}),
        ),
        (
            "completed",
            DaemonEvent::AutomationCompleted {
                automation_id: "auto_1".into(),
                automation_name: "Daily".into(),
                run_id: "run_1".into(),
                status: AutomationCompletedStatus::Succeeded,
                result: "done".into(),
            },
            json!({"type": "automation.completed", "automationId": "auto_1", "automationName": "Daily",
                "runId": "run_1", "status": "succeeded", "result": "done"}),
        ),
        (
            "automation notification",
            DaemonEvent::AutomationNotification {
                run_id: "run_1".into(),
                automation_id: "auto_1".into(),
                title: "T".into(),
                body: "B".into(),
                links: AutomationNotificationLinks {
                    run_id: "run_1".into(),
                    chat_ids: vec!["chat_1".into()],
                },
            },
            json!({"type": "automation.notification", "runId": "run_1", "automationId": "auto_1",
                "title": "T", "body": "B", "links": { "runId": "run_1", "chatIds": ["chat_1"] }}),
        ),
        (
            "notification without links",
            notification(None),
            json!({"type": "notification.created", "title": "#12 lane", "body": "→ pipeline:qa"}),
        ),
        (
            "notification with links",
            notification(Some(links)),
            json!({"type": "notification.created", "title": "#12 lane", "body": "→ pipeline:qa",
                "links": { "chatIds": ["chat_1"] }}),
        ),
        (
            "chat notification kind",
            chat_notification(Some(ChatNotificationKind::AttentionRequest)),
            json!({"type": "chat.notification", "chatId": "chat_1", "title": "T", "body": "B",
                "level": "success", "kind": "attention_request"}),
        ),
        (
            "chat notification no kind",
            chat_notification(None),
            json!({"type": "chat.notification", "chatId": "chat_1", "title": "T", "body": "B", "level": "success"}),
        ),
        (
            "artifact published",
            DaemonEvent::ArtifactPublished {
                url: "https://claude.ai/artifact/abc".into(),
            },
            json!({ "type": "artifact.published", "url": "https://claude.ai/artifact/abc" }),
        ),
    ]
}

#[test]
fn daemon_events_without_fixtures_keep_their_wire_shape() {
    for (case, event, expected) in cases() {
        assert_eq!(serde_json::to_value(&event).unwrap(), expected, "{case}");
        assert_eq!(
            serde_json::from_value::<DaemonEvent>(expected).unwrap(),
            event,
            "{case}"
        );
    }
    let published = DaemonEvent::ArtifactPublished { url: "u".into() };
    assert_eq!(
        published.chat_id(),
        None,
        "every client hears it, whatever chat is open"
    );
}

#[test]
fn client_events_round_trip() {
    for value in [
        json!({ "type": "subscribe", "chatId": "chat_1" }),
        json!({ "type": "unsubscribe", "chatId": "chat_1" }),
        json!({ "type": "subscribe:file", "path": "/a/b.ts" }),
        json!({ "type": "unsubscribe:file", "path": "/a/b.ts", "projectId": "proj_1", "chatId": "chat_1" }),
    ] {
        round_trip::<ClientEvent>(&value.to_string(), value.clone());
    }
}
