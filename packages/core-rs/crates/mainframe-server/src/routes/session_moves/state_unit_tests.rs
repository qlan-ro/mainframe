use super::*;
use serde_json::{Value, json};

fn able(both: bool) -> AdapterCapabilities {
    AdapterCapabilities {
        auto_mode: both,
        plan_mode: both,
        ..Default::default()
    }
}

fn planning(mode: ExecutionMode, model: &str) -> MovedSettings {
    let mut settings = MovedState::asking("claude").settings;
    settings.permission_mode = mode;
    settings.plan_mode = true;
    settings.model = Some(model.into());
    settings
}

#[test]
fn a_mode_the_provider_lacks_never_loosens() {
    use ExecutionMode::{AcceptEdits, Auto, Default as Ask, Yolo};
    for (case, mode, was, is, expected) in [
        ("kept", Auto, true, true, (Auto, true)),
        ("not here", Auto, true, false, (Ask, false)),
        ("not there", Auto, false, true, (Ask, true)),
        (
            "known everywhere",
            AcceptEdits,
            true,
            false,
            (AcceptEdits, false),
        ),
        ("Unattended", Yolo, false, true, (Yolo, true)),
    ] {
        let fitted = fit(planning(mode, "opus"), able(was), able(is), &[]);
        assert_eq!(
            (fitted.permission_mode, fitted.plan_mode),
            expected,
            "{case}"
        );
    }
}

#[test]
fn a_model_this_worker_does_not_list_is_left_to_the_default() {
    let model = |id: &str, resolved: &str| -> AdapterModel {
        serde_json::from_value(json!({"id":id,"label":id,"resolvedModel":resolved})).unwrap()
    };
    let listed = [model("default", "sonnet-5"), model("opus", "opus-5")];
    for (case, models, chosen, expected) in [
        ("listed", &listed[..], "opus", Some("opus")),
        ("by its full name", &listed[..], "opus-5", Some("opus")),
        ("left to the CLI", &listed[..], "default", Some("default")),
        ("not listed", &listed[..], "haiku", None),
        ("no list yet", &[], "haiku", Some("haiku")),
    ] {
        let fitted = fit(
            planning(ExecutionMode::Default, chosen),
            able(true),
            able(true),
            models,
        );
        assert_eq!(fitted.model.as_deref(), expected, "{case}");
    }
}

fn message(id: &str, role: &str, content: Value) -> ChatMessage {
    serde_json::from_value(
        json!({"id":id,"chatId":"c","type":role,"content":content,"timestamp":"now"}),
    )
    .unwrap()
}

#[test]
fn a_bookmark_marks_the_copied_prompt_of_its_turn() {
    let said = |id: &str, role: &str| message(id, role, json!([{"type":"text","text":id}]));
    let mut summary = said("summary", "user");
    summary.metadata = Some([("hidden".into(), json!(true))].into());
    let messages = [
        said("q1", "user"),
        said("a1", "assistant"),
        said("by itself", "assistant"),
        said("nothing left", "assistant"),
        message("compacted", "system", json!([{"type":"compaction"}])),
        summary,
        said("q2", "user"),
        said("a2", "assistant"),
    ];
    // Two rows of a bot's exchange went in before the second prompt.
    let copied = [
        (0, 0, true),
        (1, 1, false),
        (2, 2, false),
        (6, 5, true),
        (7, 6, false),
    ];
    let copied = copied.map(|(message, row, prompt)| Copied {
        message,
        row,
        prompt,
    });
    for (id, row) in [
        ("q1", Some(0)),
        ("by itself", Some(0)),
        ("nothing left", None),
        ("compacted", Some(5)),
        ("q2", Some(5)),
        ("gone", None),
    ] {
        assert_eq!(turn_row(id, &messages, &copied), row, "{id}");
    }
}
