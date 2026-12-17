use mainframe_types::chat::ChatMessageType;
use serde_json::json;

use super::run;
use super::tests::{ids, setup, text_message};
use crate::policy::RESULT_BUDGET_BYTES;

#[tokio::test]
async fn a_full_page_with_a_maximum_length_unicode_id_returns_a_usable_cursor() {
    let id = "𐐀".repeat(200);
    let (svc, ctx, _) = setup(vec![
        text_message(&id, ChatMessageType::Assistant, &"東".repeat(8000)),
        text_message("next", ChatMessageType::User, "continue"),
    ]);
    let args = json!({"chatId": "target", "fromEnd": false, "limit": 1, "maxChars": 8000});
    let first = run(&svc, &ctx, args).await.unwrap();
    assert_eq!(ids(&first), [id]);
    let cursor = first["nextCursor"].as_str().unwrap();
    let next = run(&svc, &ctx, json!({"chatId": "target", "cursor": cursor}))
        .await
        .unwrap();
    assert_eq!(ids(&next), ["next"]);
    let size = first.to_string().len();
    assert!(size <= RESULT_BUDGET_BYTES, "returned {size} bytes");
}

#[tokio::test]
async fn cjk_pages_and_continuations_fit_the_json_budget() {
    check_budget("東京".repeat(9000), None).await;
}

#[tokio::test]
async fn escaped_pages_and_continuations_fit_the_json_budget() {
    check_budget("\"\u{0001}\\\n".repeat(5000), None).await;
}

#[tokio::test]
async fn earlier_items_share_the_budget_with_the_latest_message() {
    check_budget("東京".repeat(9000), Some("a".repeat(8000))).await;
}

async fn check_budget(text: String, latest: Option<String>) {
    let mut messages = vec![text_message("m", ChatMessageType::Assistant, &text)];
    if let Some(latest) = &latest {
        messages.push(text_message("latest", ChatMessageType::User, latest));
    }
    let (svc, ctx, _) = setup(messages);
    let mut args = json!({ "chatId": "target", "maxChars": 8000 });
    let mut whole = String::new();
    loop {
        let out = run(&svc, &ctx, args.clone()).await.unwrap();
        let size = out.to_string().len();
        assert!(size <= RESULT_BUDGET_BYTES, "returned {size} bytes");
        if whole.is_empty()
            && let Some(latest) = &latest
        {
            assert_eq!(ids(&out), ["m", "latest"]);
            assert_eq!(out["items"][1]["text"], latest.as_str());
        } else {
            assert_eq!(ids(&out), ["m"]);
        }
        let item = &out["items"][0];
        let part = item["text"].as_str().unwrap();
        assert!(!part.is_empty());
        whole.push_str(part);
        if item["textTruncated"] == false {
            assert!(item["nextTextOffset"].is_null());
            break;
        }
        assert_eq!(item["nextTextOffset"], whole.chars().count());
        args["messageId"] = json!("m");
        args["textOffset"] = item["nextTextOffset"].clone();
    }
    assert_eq!(whole, text);
}
