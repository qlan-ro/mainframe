//! Synthetic app-server turns with images in an isolated Codex home.
#![cfg(unix)]

use std::fs;
use std::path::Path;
use std::sync::Arc;

use crate::fork_support::{options, write_fake_app_server};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use mainframe_adapter_api::{AdapterSession, WindowRequest};
use mainframe_adapter_codex::CodexSession;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_runtime::ResolvedPath;
use serde_json::{Value, json};

#[path = "image_generation/history.rs"]
mod history;

const PNG: &str =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

fn session(home: &Path, items: Value) -> CodexSession {
    fork_session(home, items, None, "thread-1", Value::Null)
}

fn fork_session(
    home: &Path,
    items: Value,
    older: Option<Value>,
    read_id: &str,
    parent: Value,
) -> CodexSession {
    let turn = json!({"id":"turn-1","status":"completed","items":items});
    let cursor = older.as_ref().map(|_| "older");
    let page = json!({"data":[turn],"nextCursor":cursor});
    let previous =
        json!({"data":[{"id":"turn-0","status":"completed","items":older}],"nextCursor":null});
    let cases = format!(
        r#"    thread/read)
      printf '{{"id":%s,"result":{{"thread":{{"id":"{read_id}","forkedFromId":{parent}}}}}}}\n' "$id"
      ;;
    thread/turns/list)
      case "$line" in
        *'"cursor":"older"'*) printf '{{"id":%s,"result":{previous}}}\n' "$id" ;;
        *) printf '{{"id":%s,"result":{page}}}\n' "$id" ;;
      esac
      ;;"#
    );
    server_session(home, &cases)
}

fn server_session(home: &Path, cases: &str) -> CodexSession {
    let fake = write_fake_app_server(home, &home.join("capture"), cases);
    let mut opts = options(Some("thread-1"), None);
    opts.codex_home = Some(home.to_owned());
    let session = CodexSession::new(
        opts,
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        Arc::new(BackgroundTaskTracker::new()),
    );
    session.set_history_executable(fake.to_str().unwrap());
    session
}

#[tokio::test]
async fn reload_recovers_saved_images_in_full_and_paged_history() {
    let home = tempfile::tempdir().unwrap();
    let dir = home.path().join("generated_images/thread-1");
    fs::create_dir_all(&dir).unwrap();
    for file in ["image.png", "call_2.png"] {
        fs::write(dir.join(file), STANDARD.decode(PNG).unwrap()).unwrap();
    }
    let session = session(
        home.path(),
        json!([
            {"type":"imageGeneration","id":"image","status":"completed","savedPath":dir.join("image.png")},
            {"type":"imageGeneration","id":"call:2","status":"completed","result":"","fileId":"synthetic",
             "revisedPrompt":"Clouds","savedPath":dir.join("call_2.png")}
        ]),
    );
    let full = session.load_history().await.unwrap();
    assert!(session.history_dependencies().is_none());
    let page = session
        .load_history_window(WindowRequest {
            turns: 2,
            enough: &|_| true,
        })
        .await
        .unwrap()
        .unwrap();
    let image = json!({"type":"image","mediaType":"image/png","data":PNG});
    for messages in [full, page.messages] {
        assert_eq!(messages.len(), 2);
        assert_eq!(json!(messages[0].content), json!([image]));
        assert_eq!(
            json!(messages[1].content),
            json!([{"type":"text","text":"Clouds"},image])
        );
    }
}

#[tokio::test]
async fn empty_results_and_missing_files_keep_only_revised_prompts() {
    let home = tempfile::tempdir().unwrap();
    let missing = home.path().join("generated_images/thread-1/missing.png");
    let session = session(
        home.path(),
        json!([
            {"type":"imageGeneration","id":"empty","status":"completed","result":""},
            {"type":"imageGeneration","id":"missing","status":"completed","savedPath":missing,
             "revisedPrompt":"Clouds"},
            {"type":"imageGeneration","id":"remote","status":"completed","fileId":"synthetic",
             "result":"","revisedPrompt":"Rain"}
        ]),
    );
    let messages = session.load_history().await.unwrap();
    assert!(session.history_dependencies().is_none());
    assert_eq!(messages.len(), 2);
    assert_eq!(
        json!(messages[0].content),
        json!([{"type":"text","text":"Clouds"}])
    );
    assert_eq!(
        json!(messages[1].content),
        json!([{"type":"text","text":"Rain"}])
    );
}

fn invalid_images(home: &Path) -> Vec<Value> {
    use std::os::unix::fs::symlink;

    let dir = home.join("generated_images/thread-1");
    let other = home.join("generated_images/thread-2");
    fs::create_dir_all(&dir).unwrap();
    fs::create_dir_all(&other).unwrap();
    let png = STANDARD.decode(PNG).unwrap();
    fs::write(home.join("outside.png"), &png).unwrap();
    fs::write(dir.join("traversal.png"), &png).unwrap();
    fs::write(other.join("other.png"), &png).unwrap();
    fs::write(dir.join("valid.png"), &png).unwrap();
    symlink(home.join("outside.png"), dir.join("link.png")).unwrap();
    fs::write(home.join("linked.png"), &png).unwrap();
    fs::hard_link(home.join("linked.png"), dir.join("hard.png")).unwrap();
    fs::write(dir.join("bad.png"), b"plain text").unwrap();
    fs::write(dir.join("partial.png"), &png[..32]).unwrap();
    let mut corrupt = png.clone();
    corrupt[42] ^= 1;
    fs::write(dir.join("corrupt.png"), corrupt).unwrap();
    fs::create_dir(dir.join("folder.png")).unwrap();
    write_oversized_png(&dir.join("large.png"), &png);

    let cases = [
        ("outside", home.join("outside.png")),
        ("other", other.join("other.png")),
        ("wrong", dir.join("valid.png")),
        ("traversal", dir.join("../thread-1/traversal.png")),
        ("link", dir.join("link.png")),
        ("hard", dir.join("hard.png")),
        ("bad", dir.join("bad.png")),
        ("partial", dir.join("partial.png")),
        ("corrupt", dir.join("corrupt.png")),
        ("folder", dir.join("folder.png")),
        ("large", dir.join("large.png")),
    ];
    cases.into_iter().map(|(id, path)| json!({
        "type":"imageGeneration","id":id,"status":"completed","savedPath":path,"revisedPrompt":id
    })).collect()
}

#[tokio::test]
async fn reload_rejects_unrelated_or_invalid_files() {
    let home = tempfile::tempdir().unwrap();
    let items = invalid_images(home.path());
    let messages = session(home.path(), json!(items))
        .load_history()
        .await
        .unwrap();
    assert_eq!(messages.len(), items.len());
    for (message, item) in messages.iter().zip(items) {
        assert_eq!(
            json!(message.content),
            json!([{"type":"text","text":item["id"]}])
        );
    }
}

#[tokio::test]
async fn live_completion_uses_the_same_thread_and_saved_image_rules() {
    use crate::common::Recorder;
    use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
    use std::time::Duration;

    let home = tempfile::tempdir().unwrap();
    let dir = home.path().join("generated_images/thread-1");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("image.png");
    fs::write(&path, STANDARD.decode(PNG).unwrap()).unwrap();
    let mut state = CodexSessionState {
        thread_id: Some("thread-1".into()),
        codex_home: Some(home.path().to_owned()),
        ..Default::default()
    };
    let expected = json!({"type":"image","mediaType":"image/png","data":PNG});
    let prompt = json!({"type":"text","text":"Clouds"});
    for (id, result, blocks) in [
        ("image", "", json!([prompt, expected])),
        ("unrelated", "", json!([prompt])),
        ("inline", PNG, json!([prompt, expected])),
    ] {
        let recorder = Recorder::new();
        let event = json!({"threadId":"thread-1","item":{
            "id":id,"type":"imageGeneration","status":"completed",
            "result":result,"savedPath":path,"revisedPrompt":"Clouds"
        }});
        handle_notification("item/completed", &event, &recorder.sink(), &mut state);
        mainframe_runtime::test_support::poll_until(
            Duration::from_secs(2),
            Duration::from_millis(5),
            async || !recorder.messages().is_empty(),
        )
        .await
        .unwrap();
        assert_eq!(json!(recorder.messages()), json!([blocks]), "{id}");
        assert_eq!(recorder.message_vendor_ids(), [Some(id.into())]);
    }
}

fn write_oversized_png(path: &Path, png: &[u8]) {
    use std::io::{Seek, SeekFrom, Write};
    let mut file = fs::File::create(path).unwrap();
    file.write_all(&png[..32]).unwrap();
    file.seek(SeekFrom::Start(20 * 1024 * 1024)).unwrap();
    file.write_all(&png[32..]).unwrap();
}

#[tokio::test]
async fn reload_never_follows_a_symlinked_generated_directory() {
    let home = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    fs::create_dir(outside.path().join("thread-1")).unwrap();
    fs::write(
        outside.path().join("thread-1/image.png"),
        STANDARD.decode(PNG).unwrap(),
    )
    .unwrap();
    let root = home.path().join("generated_images");
    std::os::unix::fs::symlink(outside.path(), &root).unwrap();
    let items = json!([{
        "type":"imageGeneration","id":"image","status":"completed",
        "savedPath":root.join("thread-1/image.png"),"revisedPrompt":"Clouds"
    }]);
    let messages = session(home.path(), items).load_history().await.unwrap();
    assert_eq!(messages.len(), 1);
    assert_eq!(
        json!(messages[0].content),
        json!([{"type":"text","text":"Clouds"}])
    );
}
