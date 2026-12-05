use super::*;

fn upload(filename: &str, bytes: &[u8]) -> AttachmentUpload {
    AttachmentUpload {
        filename: filename.into(),
        mime_type: "application/octet-stream".into(),
        data: mainframe_types::base64_data::encode(bytes),
    }
}

#[tokio::test]
async fn save_list_get_delete_roundtrip() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = FsAttachmentContext::new(dir.path().join("attachments"));
    let meta = ctx
        .save("todo-1", upload("notes.txt", b"hello"))
        .await
        .unwrap();
    assert_eq!(meta.filename, "notes.txt");
    assert_eq!(meta.size_bytes, 5);

    let list = ctx.list("todo-1").await.unwrap();
    assert_eq!(list.len(), 1);

    let fetched = ctx.get("todo-1", &meta.id).await.unwrap().unwrap();
    assert_eq!(
        mainframe_types::base64_data::decode_lenient(&fetched.data),
        b"hello"
    );

    ctx.delete("todo-1", &meta.id).await.unwrap();
    assert!(ctx.list("todo-1").await.unwrap().is_empty());
}

#[tokio::test]
async fn zero_byte_file_saves() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = FsAttachmentContext::new(dir.path().join("attachments"));
    let meta = ctx.save("todo-1", upload("empty.txt", b"")).await.unwrap();
    assert_eq!(meta.size_bytes, 0);
}

/// The uploaded file name is sanitized on disk but kept verbatim in the record.
#[tokio::test]
async fn file_names_are_sanitized_on_disk_only() {
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().join("attachments");
    let ctx = FsAttachmentContext::new(&base);
    let meta = ctx
        .save("todo-1", upload("../../etc/pass wd*.txt", b"x"))
        .await
        .unwrap();
    assert_eq!(meta.filename, "../../etc/pass wd*.txt");
    assert!(
        base.join("todo-1")
            .join(format!("{}-pass wd_.txt", meta.id))
            .exists()
    );
    assert!(!dir.path().join("etc").exists());
}

/// Entity and attachment ids that are not single safe segments never
/// touch the filesystem: writes fail, reads are empty, deletes are no-ops.
#[tokio::test]
async fn traversal_ids_are_rejected() {
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().join("attachments");
    let ctx = FsAttachmentContext::new(&base);
    let kept = ctx.save("todo-1", upload("a.txt", b"a")).await.unwrap();

    let err = ctx
        .save("../escape", upload("a.txt", b"a"))
        .await
        .unwrap_err();
    assert_eq!(
        err.to_string(),
        "Invalid entityId path segment: \"../escape\""
    );
    assert!(!dir.path().join("escape").exists());

    assert!(ctx.list("../todo-1").await.unwrap().is_empty());
    assert!(ctx.get("todo-1", "../todo-1/x").await.unwrap().is_none());
    assert!(ctx.get("todo-1/..", &kept.id).await.unwrap().is_none());
    ctx.delete("todo-1", "..").await.unwrap();
    ctx.delete("..", &kept.id).await.unwrap();
    assert_eq!(ctx.list("todo-1").await.unwrap().len(), 1);
}

#[tokio::test]
async fn list_returns_attachments_oldest_first() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = FsAttachmentContext::new(dir.path().join("attachments"));
    let entity = dir.path().join("attachments").join("todo-1");
    std::fs::create_dir_all(&entity).unwrap();
    for (id, created_at) in [
        ("bbbbbbbbbbbbbbbbbbbbb", "2026-01-02T00:00:00Z"),
        ("aaaaaaaaaaaaaaaaaaaaa", "2026-01-01T00:00:00Z"),
    ] {
        let meta = PluginAttachmentMeta {
            id: id.into(),
            filename: format!("{id}.txt"),
            mime_type: "text/plain".into(),
            size_bytes: 1,
            created_at: created_at.into(),
        };
        std::fs::write(
            entity.join(format!("{id}.json")),
            serde_json::to_vec(&meta).unwrap(),
        )
        .unwrap();
    }
    let ids: Vec<String> = ctx
        .list("todo-1")
        .await
        .unwrap()
        .into_iter()
        .map(|meta| meta.id)
        .collect();
    assert_eq!(ids, ["aaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbb"]);
}

#[tokio::test]
async fn json_payload_lists_once_and_downloads_intact() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = FsAttachmentContext::new(dir.path());
    let payload = br#"{"id":"fake","filename":"fake","mimeType":"text/plain","sizeBytes":0,"createdAt":"today"}"#;
    let meta = ctx
        .save("todo", upload("report.json", payload))
        .await
        .unwrap();
    let listed = ctx.list("todo").await.unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, meta.id);
    let data = ctx.get("todo", &meta.id).await.unwrap().unwrap();
    assert_eq!(base64_data::decode_lenient(&data.data), payload);
}
