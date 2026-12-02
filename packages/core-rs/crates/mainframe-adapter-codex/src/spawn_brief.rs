use std::collections::HashMap;

use async_compression::tokio::bufread::ZstdDecoder;
use serde_json::Value;
use tokio::io::{AsyncBufRead, AsyncBufReadExt, BufReader};

use crate::rollout_reader::{RolloutReaderDeps, resolve_rollout_path};

pub(crate) fn spawn_brief(item: &Value) -> Option<(&str, String)> {
    if item["type"] != "function_call" || item["name"] != "spawn_agent" {
        return None;
    }
    let id = item["call_id"].as_str()?;
    let args: Value = serde_json::from_str(item["arguments"].as_str()?).ok()?;
    // Codex marks direct plaintext V2 calls with an explicitly empty encryption list.
    if args.get("task_name").is_some()
        && !(item["namespace"] == "collaboration"
            && item["encrypted_function_args"]
                .as_array()
                .is_some_and(Vec::is_empty))
    {
        return None;
    }
    let prompt = args["message"].as_str().map(str::to_owned).or_else(|| {
        Some(
            args["items"]
                .as_array()?
                .iter()
                .filter_map(|item| item["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n"),
        )
    })?;
    (!prompt.trim().is_empty()).then_some((id, prompt))
}

pub(crate) async fn rollout_spawn_briefs(
    path: &str,
    thread_id: &str,
    deps: Option<&RolloutReaderDeps>,
) -> Option<HashMap<String, String>> {
    let path = resolve_rollout_path(path, Some(thread_id), deps).await?;
    let file = BufReader::new(tokio::fs::File::open(&path).await.ok()?);
    let reader: Box<dyn AsyncBufRead + Unpin + Send> =
        if path.extension().is_some_and(|ext| ext == "zst") {
            Box::new(BufReader::new(ZstdDecoder::new(file)))
        } else {
            Box::new(file)
        };
    let mut lines = reader.lines();
    let mut briefs = HashMap::new();
    while let Some(line) = lines.next_line().await.ok()? {
        if !line.contains("\"spawn_agent\"") {
            continue;
        }
        let Ok(record) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if record["type"] == "response_item"
            && let Some((id, prompt)) = spawn_brief(&record["payload"])
        {
            briefs.insert(id.to_owned(), prompt);
        }
    }
    Some(briefs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_compression::tokio::write::ZstdEncoder;
    use serde_json::json;
    use tokio::io::AsyncWriteExt;

    #[test]
    fn v2_spawn_requires_provider_plaintext_marker() {
        let call = |namespace, message, marker: Option<Value>| {
            let mut item = json!({
                "type": "function_call", "namespace": namespace, "name": "spawn_agent",
                "call_id": "spawn",
                "arguments": json!({"message": message, "task_name": "review"}).to_string()
            });
            if let Some(marker) = marker {
                item["encrypted_function_args"] = marker;
            }
            item
        };
        let plaintext = call("collaboration", "Read the diff.", Some(json!([])));
        assert_eq!(
            spawn_brief(&plaintext),
            Some(("spawn", "Read the diff.".into()))
        );
        for item in [
            call("collaboration", "ciphertext", Some(json!(["message"]))),
            call("collaboration", "ambiguous", None),
            call("custom", "unverified", Some(json!([]))),
        ] {
            assert!(spawn_brief(&item).is_none());
        }
    }

    #[tokio::test]
    #[expect(clippy::unwrap_used, reason = "Test fixtures and assertions")]
    async fn recovers_the_same_spawn_brief_from_plain_and_compressed_rollouts() {
        let root = tempfile::tempdir().unwrap();
        let plain = root.path().join("rollout-parent.jsonl");
        let compressed = root.path().join("rollout-parent.jsonl.zst");
        let record = json!({"type":"response_item","payload":{
            "type":"function_call","namespace":"agents","name":"spawn_agent",
            "call_id":"spawn","arguments":json!({"items":[{"type":"text","text":"Read the diff."}]}).to_string()
        }});
        let line = format!("{record}\n");
        tokio::fs::write(&plain, &line).await.unwrap();
        let mut writer = ZstdEncoder::new(tokio::fs::File::create(&compressed).await.unwrap());
        writer.write_all(line.as_bytes()).await.unwrap();
        writer.shutdown().await.unwrap();

        let deps = RolloutReaderDeps {
            sessions_root: Some(root.path().into()),
        };
        for path in [plain, compressed] {
            let briefs = rollout_spawn_briefs(path.to_str().unwrap(), "parent", Some(&deps))
                .await
                .unwrap();
            assert_eq!(
                briefs.get("spawn").map(String::as_str),
                Some("Read the diff.")
            );
        }
    }
}
