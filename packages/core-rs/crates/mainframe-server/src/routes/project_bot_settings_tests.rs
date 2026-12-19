//! J35's first release: a member edits a private specialist's instructions
//! and its Ask first or Manual mode, keeping its direct conversation; a save
//! over settings that changed since they were read is refused.

use super::*;

fn settings(previous: (&str, &str), next: (&str, &str)) -> Value {
    json!({
        "previous": { "instructions": previous.0, "delegation": previous.1 },
        "instructions": next.0,
        "delegation": next.1,
    })
}

#[tokio::test]
async fn edited_instructions_reach_the_next_turn_of_the_same_conversation() {
    let bots = Bots::start("bot-settings").await;
    let finch = bots.finch().await;
    let chat = bots.open(&finch).await;
    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&chat, "First", None, None)
        .await
        .unwrap();

    let route = format!("PUT {}/{finch}/settings", bots.base);
    let body = settings(("Review designs.", "ask"), ("Review copy.", "manual"));
    let saved = bots.client.data(&route, &body).await;
    assert_eq!(
        (
            &saved["instructions"],
            &saved["delegation"],
            &saved["chatId"]
        ),
        (&json!("Review copy."), &json!("manual"), &json!(chat))
    );
    assert_eq!(bots.open(&finch).await, chat);
    bots.live.end_turn(&chat, "success");
    manager
        .send_message(&chat, "Second", None, None)
        .await
        .unwrap();
    let [first, second] = bots.sent_to(&chat).try_into().unwrap();
    assert!(
        first.contains("Bot instructions:\nReview designs."),
        "{first}"
    );
    assert!(
        second.contains("Bot instructions:\nReview copy."),
        "{second}"
    );

    let atlas = bots.directory().await["bots"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let stale =
        "Finch's settings changed since you opened them. Reopen them to see the current ones.";
    let manual = r#"{"previous":{"instructions":"Review copy.","delegation":"manual"},"instructions":"","delegation":"#;
    bots.client
        .assert_refused(409, &format!("{route} | {body} | {stale}"))
        .await;
    bots.client
        .assert_refused(
            404,
            &format!(
                "PUT {base}/{atlas}/settings | {manual}\"ask\"}} | Specialist not found
                 PUT {base}/missing/settings | {manual}\"ask\"}} | Specialist not found",
                base = bots.base
            ),
        )
        .await;
    let (status, _) = bots
        .client
        .send(&route, format!("{manual}\"automatic\"}}"))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let kept = &bots.directory().await["bots"][1];
    assert_eq!(
        (&kept["instructions"], &kept["delegation"]),
        (&json!("Review copy."), &json!("manual"))
    );
}
