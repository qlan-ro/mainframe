//! History answers as turn rows (#467) through the dispatcher: a connection
//! that opted in gets rows (plain, base64 batches or binary frames) and turn
//! ids on search matches; one that did not gets the item answer unchanged.

use serde_json::{Value, json};

use super::tests::{call_with, chat_with_history};

fn inflate(payload: &[u8]) -> Vec<Value> {
    use std::io::Read;
    let mut text = String::new();
    flate2::read::ZlibDecoder::new(payload)
        .read_to_string(&mut text)
        .unwrap();
    serde_json::from_str(&text).unwrap()
}

#[tokio::test]
async fn history_around_answers_with_stamped_rows_holding_the_item_answers_frames() {
    let (_keep, ctx, chat) = chat_with_history().await;
    let params = json!({"sessionId":chat,"itemId":"m50","before":3,"after":2});
    let (items, _) = call_with(
        &ctx,
        "_mainframe.dev/history_around",
        params.clone(),
        |_| {},
    )
    .await;
    let (rows, _) = call_with(
        &ctx,
        "_mainframe.dev/history_around",
        params.clone(),
        |conn| {
            conn.mark_turn_rows_opted_in();
        },
    )
    .await;
    let result = &rows["result"];
    assert!(result.get("updates").is_none(), "{result}");
    assert_eq!(result["targetItemId"], items["result"]["targetItemId"]);
    let rows = result["rows"].as_array().unwrap();
    // Every message of this transcript is a prompt, so each is its own turn.
    assert_eq!(rows.len(), 6);
    for row in rows {
        assert_eq!(row["origin"], "prompt");
        assert_eq!(row["state"], json!({"phase": "ended", "needsYou": false}));
        assert!(row["turnId"].as_str().unwrap().starts_with("turn:"));
    }
    let flattened: Vec<Value> = rows
        .iter()
        .flat_map(|row| row["items"].as_array().unwrap().clone())
        .collect();
    assert_eq!(Value::Array(flattened.clone()), items["result"]["updates"]);

    let (binary, frames) = call_with(&ctx, "_mainframe.dev/history_around", params, |conn| {
        conn.mark_turn_rows_opted_in();
        conn.mark_binary_history_frames_opted_in();
    })
    .await;
    assert_eq!(binary["result"]["rowFrames"], true);
    assert_eq!(binary["result"]["batchFrames"], frames.len());
    let decoded: Vec<Value> = frames
        .iter()
        .flat_map(|raw| {
            inflate(
                &mainframe_acp::binary_frame::decode_frame(raw)
                    .unwrap()
                    .payload,
            )
        })
        .collect();
    assert_eq!(decoded, *rows);
}

#[tokio::test]
async fn history_search_names_each_matchs_turn_only_for_a_turn_rows_client() {
    let (_keep, ctx, chat) = chat_with_history().await;
    let params = json!({"sessionId":chat,"query":"message 7"});
    let (items, _) = call_with(
        &ctx,
        "_mainframe.dev/history_search",
        params.clone(),
        |_| {},
    )
    .await;
    assert!(items["result"]["matches"][0].get("turnId").is_none());
    let (rows, _) = call_with(&ctx, "_mainframe.dev/history_search", params, |conn| {
        conn.mark_turn_rows_opted_in();
    })
    .await;
    let first = &rows["result"]["matches"][0];
    assert_eq!(
        first["turnId"],
        format!("turn:{}", first["containerId"].as_str().unwrap())
    );
    assert_eq!(rows["result"]["total"], items["result"]["total"]);
}
