use serde_json::json;

use super::*;
use crate::errors::{ErrorCode, tool_success};
use crate::input::golden::{fixture_keys, schema_properties};
use crate::test_support::{FakeDrafts, FakePort, FakePreviews, service_with_all};
use crate::test_tasks::FakeTasks;

async fn call(text: &str, args: Value) -> Result<Value, ToolError> {
    let port = FakePort::new();
    let mut chat = port.add_chat("caller");
    chat.working = true;
    port.put(chat);
    let drafts = FakeDrafts {
        text: text.into(),
        ..FakeDrafts::default()
    };
    let (svc, ctx) = service_with_all(
        port,
        FakeTasks::default(),
        FakePreviews::default(),
        drafts,
        "caller",
    );
    run(&svc, &ctx, args).await
}

#[test]
fn schema_matches_the_input_struct() {
    let accept = json!({ "artifactId": "d", "path": "index.html", "offset": 0 });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    assert!(parse_args::<Input>(accept).is_ok());
    for args in [
        json!({ "artifactId": "../d" }),
        json!({ "artifactId": "d", "path": "" }),
        json!({ "artifactId": "d", "projectId": "other" }),
    ] {
        assert!(parse_args::<Input>(args.clone()).is_err(), "{args}");
    }
}

#[tokio::test]
async fn lists_files_without_text_until_one_is_named() {
    let result = call("secret", json!({ "artifactId": "d" })).await.unwrap();
    assert_eq!(result["revision"], 4);
    assert_eq!(
        result["files"],
        json!([{ "path": "index.html", "bytes": 6 }])
    );
    assert!(result.get("text").is_none());
    let missing = call("x", json!({ "artifactId": "d", "path": "gone" })).await;
    assert_eq!(missing.unwrap_err().code, ErrorCode::InvalidRequest);
}

#[tokio::test]
async fn long_files_come_back_whole_in_parts_within_the_result_budget() {
    let text = "é\"line\"\n\u{1}".repeat(5_000);
    let (mut offset, mut joined, mut parts) = (0, String::new(), 0);
    loop {
        let args = json!({ "artifactId": "d", "path": "index.html", "offset": offset });
        let result = call(&text, args).await.unwrap();
        assert!(result.to_string().len() <= RESULT_BUDGET_BYTES);
        assert_eq!(tool_success(result.clone())["isError"], false);
        joined.push_str(result["text"].as_str().unwrap());
        parts += 1;
        let Some(next) = result["nextOffset"].as_u64() else {
            break;
        };
        offset = next;
    }
    assert!(parts > 1);
    assert_eq!(joined, text);
    let inside = json!({ "artifactId": "d", "path": "index.html", "offset": 1 });
    assert_eq!(
        call(&text, inside).await.unwrap_err().code,
        ErrorCode::InvalidRequest
    );
}
