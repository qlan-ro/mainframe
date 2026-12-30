use super::*;
use mainframe_types::project_bots::prepend_instructions;
use mainframe_types::turn_context::{TurnContext, turn_preamble};
use serde_json::json;

#[tokio::test]
async fn a_session_is_hidden_or_titled_by_its_best_source() {
    let prompt = json!({"type": "user", "cwd": "/p", "message": {"content": "Fix login"}});
    let with = |fields: Value| {
        let mut line = prompt.clone();
        let fields = fields.as_object().unwrap().clone();
        line.as_object_mut().unwrap().extend(fields);
        line.to_string()
    };
    let long = "x".repeat(2 * usize::try_from(READ_BYTES).unwrap());
    let renamed = [
        r#"{"cwd":"/p","customTitle":"old"}"#,
        &long,
        r#"{"customTitle":"new"}"#,
        r#"{"customTitle":" "}"#,
    ]
    .join("\n");
    let memory = TurnContext {
        global_memory: Some("Prefers metric. ".repeat(200)),
        ..TurnContext::default()
    };
    let sent = prepend_instructions(&turn_preamble(None, Some(&memory)).unwrap(), "Fix login");
    let titles = json!({"customTitle": "My Title", "aiTitle": "AI Title"});
    let asked = Some("Fix login");
    for (case, transcript, expected) in [
        ("custom title", with(titles), Some(("My Title", asked))),
        (
            "ai title",
            with(json!({"aiTitle": "AI Title"})),
            Some(("AI Title", asked)),
        ),
        ("first prompt", with(json!({})), Some(("Fix login", asked))),
        (
            "first prompt behind private context",
            with(json!({"message": {"content": sent}})),
            Some(("Fix login", asked)),
        ),
        (
            "first prompt block behind private context",
            with(json!({"message": {"content": [{"type": "text", "text": sent}]}})),
            Some(("Fix login", asked)),
        ),
        (
            "no prompt",
            r#"{"type":"system","cwd":"/p"}"#.into(),
            Some(("(session)", None)),
        ),
        (
            "renamed past the head, then blanked",
            renamed,
            Some(("new", None)),
        ),
        ("sidechain", with(json!({"isSidechain": true})), None),
        ("team", with(json!({"teamName": "acme"})), None),
        ("another project", with(json!({"cwd": "/p-web"})), None),
    ] {
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(file.path(), transcript).unwrap();
        let candidate = Candidate {
            session_id: "abc".to_string(),
            file_path: file.path().to_string_lossy().to_string(),
            mtime_ms: 1000.0,
            size: 0,
        };
        let session = enrich_session(&candidate, &"/p".into()).await;
        let shown = session
            .as_ref()
            .map(|s| (s.title.as_deref().unwrap(), s.first_prompt.as_deref()));
        assert_eq!(shown, expected, "{case}");
        let named = matches!(
            case,
            "custom title" | "ai title" | "renamed past the head, then blanked"
        );
        let name = session.as_ref().and_then(|s| s.name.as_deref());
        let title = shown.map(|(title, _)| title);
        assert_eq!(name, title.filter(|_| named), "{case}");
    }
}

#[tokio::test]
async fn a_session_is_listed_with_the_model_that_answered_last() {
    let answer =
        |model: &str| json!({"type": "assistant", "message": {"model": model}}).to_string();
    let lines = [
        json!({"type": "user", "cwd": "/p", "message": {"content": "Hi"}}).to_string(),
        answer("claude-haiku-4-5"),
        answer("claude-opus-5-5"),
        answer("<synthetic>"),
    ];
    let file = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(file.path(), lines.join("\n")).unwrap();
    let candidate = Candidate {
        session_id: "abc".to_string(),
        file_path: file.path().to_string_lossy().to_string(),
        mtime_ms: 1000.0,
        size: 0,
    };
    let session = enrich_session(&candidate, &"/p".into()).await.unwrap();
    assert_eq!(session.model.as_deref(), Some("claude-opus-5-5"));
}
