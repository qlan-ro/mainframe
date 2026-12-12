use std::collections::HashSet;
use std::sync::Arc;

use serde_json::json;

use crate::history_page::{TurnsPage, fetch, is_unknown_method, known_to_lack, remember_lacking};
use crate::jsonrpc::{JsonRpcClient, JsonRpcError};
use crate::types::{ThreadReadResult, ThreadReadTurn};

pub(crate) async fn read_complete(
    client: &Arc<JsonRpcClient>,
    thread_id: &str,
    executable: &str,
) -> Result<Vec<ThreadReadTurn>, JsonRpcError> {
    read_until(client, thread_id, executable, |_| false).await
}

/// Visits each new turn newest first; returns the collected pages oldest first.
pub(crate) async fn read_until(
    client: &Arc<JsonRpcClient>,
    thread_id: &str,
    executable: &str,
    mut enough: impl FnMut(&ThreadReadTurn) -> bool,
) -> Result<Vec<ThreadReadTurn>, JsonRpcError> {
    if known_to_lack(executable) {
        return read_legacy(client, thread_id).await;
    }
    let mut turns = Vec::new();
    let mut cursor: Option<String> = None;
    let mut seen = HashSet::new();
    loop {
        let value = match fetch(client, thread_id, 100, cursor.as_deref()).await {
            Ok(value) => value,
            Err(error) if cursor.is_none() && is_unknown_method(&error.0) => {
                remember_lacking(executable);
                return read_legacy(client, thread_id).await;
            }
            Err(error) => return Err(error),
        };
        let page: TurnsPage =
            serde_json::from_value(value).map_err(|error| JsonRpcError(error.to_string()))?;
        let done = page.data.iter().any(&mut enough);
        turns.extend(page.data);
        let Some(next) = page
            .next_cursor
            .filter(|cursor| !done && !cursor.is_empty())
        else {
            turns.reverse();
            return Ok(turns);
        };
        if !seen.insert(next.clone()) {
            return Err(JsonRpcError(
                "Codex repeated a history page cursor".to_string(),
            ));
        }
        cursor = Some(next);
    }
}

async fn read_legacy(
    client: &Arc<JsonRpcClient>,
    thread_id: &str,
) -> Result<Vec<ThreadReadTurn>, JsonRpcError> {
    let value = client
        .request(
            "thread/read",
            Some(json!({
                "threadId": thread_id, "includeTurns": true,
            })),
        )
        .await?;
    let read: ThreadReadResult =
        serde_json::from_value(value).map_err(|error| JsonRpcError(error.to_string()))?;
    if read.thread.id != thread_id {
        return Err(JsonRpcError(
            "Codex returned history for a different thread".into(),
        ));
    }
    Ok(read.thread.turns.unwrap_or_default())
}
