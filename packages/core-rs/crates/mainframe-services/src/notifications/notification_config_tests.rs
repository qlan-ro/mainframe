use super::*;
use mainframe_types::settings::{
    NotificationChatConfig, NotificationOtherConfig, NotificationPermissionConfig,
};

fn config(chat: [bool; 3], permission: [bool; 3], plugin: bool) -> NotificationConfig {
    NotificationConfig {
        chat: NotificationChatConfig {
            task_complete: chat[0],
            session_error: chat[1],
            attention_request: chat[2],
        },
        permission: NotificationPermissionConfig {
            tool_request: permission[0],
            user_question: permission[1],
            plan_approval: permission[2],
        },
        other: NotificationOtherConfig { plugin },
    }
}

const ALL_ON: [bool; 3] = [true, true, true];

#[test]
fn stored_config_salvages_each_group_independently() {
    let cases: [(&str, Option<&str>, NotificationConfig); 8] = [
        ("no row", None, config(ALL_ON, ALL_ON, true)),
        (
            "invalid json",
            Some("not-json"),
            config(ALL_ON, ALL_ON, true),
        ),
        ("non-object root", Some("123"), config(ALL_ON, ALL_ON, true)),
        (
            "non-object groups",
            Some(r#"{"chat":[false],"other":"x"}"#),
            config(ALL_ON, ALL_ON, true),
        ),
        (
            "valid overrides",
            Some(r#"{"chat":{"taskComplete":false},"other":{"plugin":false}}"#),
            config([false, true, true], ALL_ON, false),
        ),
        (
            "bad leaf drops only its group",
            Some(
                r#"{"chat":{"taskComplete":false},"permission":{"toolRequest":"false","userQuestion":false}}"#,
            ),
            config([false, true, true], ALL_ON, true),
        ),
        (
            "attention request",
            Some(r#"{"chat":{"attentionRequest":false}}"#),
            config([true, true, false], ALL_ON, true),
        ),
        (
            "unknown groups and keys",
            Some(r#"{"chat":{"sessionError":false,"extra":1},"bogus":{"x":1}}"#),
            config([true, false, true], ALL_ON, true),
        ),
    ];
    for (name, stored, expected) in cases {
        assert_eq!(parse_notification_config(stored), expected, "{name}");
    }
}

#[test]
fn a_request_patch_is_strict_and_applies_only_present_leaves() {
    let patch: NotificationConfigPatch =
        serde_json::from_str(r#"{"permission":{"planApproval":false},"other":{}}"#).unwrap();
    let base = config([false, true, true], ALL_ON, false);
    assert_eq!(
        patch.apply_to(base),
        config([false, true, true], [true, true, false], false)
    );
    assert!(
        serde_json::from_str::<NotificationConfigPatch>(r#"{"chat":{"taskComplete":"yes"}}"#)
            .is_err()
    );
    assert!(serde_json::from_str::<NotificationConfigPatch>(r#"{"chat":7}"#).is_err());
}

#[test]
fn permission_prompts_route_to_their_toggle() {
    type Disable = fn(&mut NotificationConfig);
    let on = NotificationConfig::default();
    let cases: [(Option<&str>, Disable); 4] = [
        (Some("AskUserQuestion"), |c| {
            c.permission.user_question = false
        }),
        (Some("ExitPlanMode"), |c| c.permission.plan_approval = false),
        (Some("Bash"), |c| c.permission.tool_request = false),
        (None, |c| c.permission.tool_request = false),
    ];
    for (tool, disable) in cases {
        let mut off = on.clone();
        disable(&mut off);
        assert!(should_notify_permission(&on, tool), "{tool:?} on");
        assert!(!should_notify_permission(&off, tool), "{tool:?} off");
    }
}
