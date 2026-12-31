use super::*;
use mainframe_types::adapter::FILE_LINKS_PROMPT;

#[tokio::test]
async fn an_agent_that_appends_to_its_system_prompt_is_told_how_to_link_files() {
    let rule = json!({"antigravity":{"systemPrompt":{"append":FILE_LINKS_PROMPT}}});
    for resume in [false, true] {
        let fixture = Fixture::new();
        let meta = fixture.root.path().join("session-meta");
        for expected in [Value::Null, rule.clone()] {
            let s = fixture.session(resume);
            start(s.as_ref()).await;
            s.kill().await.unwrap();
            let sent: Value = serde_json::from_slice(&std::fs::read(&meta).unwrap()).unwrap();
            assert_eq!(sent, expected);
            std::fs::write(fixture.root.path().join("appends"), "").unwrap();
        }
        fixture.session(true).load_history().await.unwrap();
        assert_eq!(std::fs::read(&meta).unwrap(), b"null", "history only reads");
    }
}
