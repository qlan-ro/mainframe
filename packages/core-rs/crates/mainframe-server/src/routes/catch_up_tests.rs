use crate::chat_test_support::written_chat;
use crate::credentials::test_support::SECRET;
use mainframe_types::sync::LockExt as _;
use serde_json::{Value, json};

#[tokio::test]
async fn a_press_gives_three_points_from_the_whole_chat_even_with_titles_switched_off() {
    let dir = tempfile::tempdir().unwrap();
    let it = written_chat(dir.path()).await;
    let route = format!("POST /api/chats/{}/catch-up", it.chat);
    assert_eq!(it.client.data(&route, "").await, Value::Null);

    let db = &it.client.ctx.core.db;
    let off = db.call(|db| {
        db.settings
            .set("general", "titleGeneration.disabled", "true")
    });
    off.await.unwrap();
    let answer = "Done: Tax shows before payment.\n**Open:** Two tests fail.\nDecided: -";
    *it.writer.answer.lock_recover() = Some(answer.into());
    assert_eq!(
        it.client.data(&route, "").await,
        json!({"done": "Tax shows before payment.", "open": "Two tests fail."})
    );
    let prompts = it.writer.prompts.lock_recover().clone();
    assert!(prompts[1].contains("Show the tax first") && prompts[1].contains("now shows tax"));
    assert!(!prompts[1].contains(SECRET));

    *it.writer.answer.lock_recover() = Some("I can't tell.".into());
    assert_eq!(it.client.data(&route, "").await, Value::Null);
}
