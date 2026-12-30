//! `respond::ok` holds the whole body as a `Value`; a large chat is written row by row.

use axum::Json;
use axum::response::{IntoResponse, Response};
use mainframe_types::claude_workflow::ClaudeWorkflowRun;
use mainframe_types::display::{ChatHistoryPayload, DisplayMessage};
use serde::ser::{Error as _, SerializeSeq as _};
use serde::{Serialize, Serializer};

/// Fields in sorted order, so the bytes match `respond::ok`.
#[derive(Serialize)]
struct Envelope {
    data: Data,
    success: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Data {
    #[serde(serialize_with = "one_by_one")]
    messages: Vec<DisplayMessage>,
    transcript_missing: bool,
    #[serde(serialize_with = "one_by_one")]
    workflow_runs: Vec<ClaudeWorkflowRun>,
}

fn one_by_one<T: Serialize, S: Serializer>(items: &[T], out: S) -> Result<S::Ok, S::Error> {
    let mut seq = out.serialize_seq(Some(items.len()))?;
    for item in items {
        // Through a `Value` for its sorted keys.
        let item = serde_json::to_value(item).map_err(S::Error::custom)?;
        seq.serialize_element(&item)?;
    }
    seq.end()
}

pub(super) fn respond(payload: ChatHistoryPayload) -> Response {
    let ChatHistoryPayload {
        messages,
        transcript_missing,
        workflow_runs,
    } = payload;
    let data = Data {
        messages,
        transcript_missing,
        workflow_runs,
    };
    Json(Envelope {
        data,
        success: true,
    })
    .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use serde_json::json;

    async fn bytes(response: Response) -> Vec<u8> {
        let body = to_bytes(response.into_body(), usize::MAX).await;
        body.unwrap().to_vec()
    }

    #[tokio::test]
    async fn the_body_has_the_bytes_of_the_shared_envelope() {
        let full: ChatHistoryPayload = serde_json::from_value(json!({
            "messages": [
                { "id": "m1", "chatId": "c", "type": "user", "timestamp": "t",
                  "content": [{ "type": "text", "text": "é \"quoted\"\n" }] },
                { "id": "m2", "chatId": "c", "type": "assistant", "timestamp": "t",
                  "content": [{ "type": "tool_call", "id": "call", "name": "Bash",
                      "input": { "z": 1, "a": { "y": 0.5, "b": null } }, "category": "default" }],
                  "metadata": { "zeta": 1, "alpha": [true], "mid": { "z": 1, "a": 2 } } }
            ],
            "transcriptMissing": true,
            "workflowRuns": []
        }))
        .unwrap();
        let empty = ChatHistoryPayload {
            messages: Vec::new(),
            transcript_missing: false,
            workflow_runs: Vec::new(),
        };
        for payload in [full, empty] {
            let expected = crate::respond::ok(payload.clone());
            let actual = respond(payload);
            assert_eq!(actual.headers(), expected.headers());
            assert_eq!(bytes(actual).await, bytes(expected).await);
        }
    }
}
