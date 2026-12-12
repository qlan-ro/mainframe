use super::*;
use mainframe_types::base64_data::encode;

fn attachment(name: &str, kind: AttachmentKind, data: &str) -> StoredAttachment {
    StoredAttachment {
        name: name.into(),
        media_type: "application/octet-stream".into(),
        size_bytes: data.len() as i64,
        kind,
        data: encode(data.as_bytes()),
        original_path: None,
        materialized_path: None,
    }
}

#[test]
fn sanitize_collapses_disallowed_runs_and_strips_directories() {
    assert_eq!(sanitize_file_name("a b*c**d.txt"), "a b_c_d.txt");
    assert_eq!(sanitize_file_name("***"), "_");
    assert_eq!(sanitize_file_name("   "), "attachment.bin");
    assert_eq!(sanitize_file_name("../../etc/passwd"), "passwd");
}

#[tokio::test]
async fn saves_materializes_lists_and_deletes_a_chats_attachments() {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path());
    let metas = store
        .save(
            "chat-1",
            vec![
                attachment("photo.png", AttachmentKind::Image, "fake-image-data"),
                attachment("../../etc/passwd", AttachmentKind::File, "data"),
            ],
        )
        .await
        .unwrap();
    let (image, file) = (&metas[0], &metas[1]);
    assert_eq!(
        (image.name.as_str(), image.kind),
        ("photo.png", AttachmentKind::Image)
    );

    let image_path = image.materialized_path.clone().unwrap();
    assert_eq!(
        tokio::fs::read(&image_path).await.unwrap(),
        b"fake-image-data"
    );
    let retrieved = store.get("chat-1", &image.id).await.unwrap();
    assert_eq!(retrieved.name, "photo.png");
    assert_eq!(retrieved.data, encode(b"fake-image-data"));
    assert_eq!(retrieved.materialized_path, image.materialized_path);

    let file_path = file.materialized_path.as_ref().unwrap();
    assert!(!file_path.contains(".."), "traversal kept in {file_path}");
    assert!(file_path.contains(&dir.path().to_string_lossy().into_owned()));

    let mut names: Vec<String> = store
        .list("chat-1")
        .await
        .into_iter()
        .map(|a| a.name)
        .collect();
    names.sort();
    assert_eq!(names, ["../../etc/passwd", "photo.png"]);
    assert!(store.get("chat-1", "nonexistent-id").await.is_none());
    assert!(store.list("unknown-chat").await.is_empty());

    store.delete_chat("chat-1").await;
    assert!(store.list("chat-1").await.is_empty());
    assert!(tokio::fs::metadata(&image_path).await.is_err());
}

#[tokio::test]
async fn rejects_traversal_in_chat_and_attachment_ids() {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path());
    let err = store
        .save(
            "../evil",
            vec![attachment("x.txt", AttachmentKind::File, "")],
        )
        .await
        .unwrap_err();
    assert!(matches!(err, AttachmentError::InvalidChatId(_)));
    assert_eq!(err.to_string(), "Invalid chatId path segment: \"../evil\"");

    assert!(store.get("../../etc", "passwd").await.is_none());
    assert!(store.list("../evil").await.is_empty());
    store.delete_chat("../evil").await;

    let victim = store
        .save(
            "chat-victim",
            vec![attachment("s.txt", AttachmentKind::File, "")],
        )
        .await
        .unwrap();
    let escape = format!("../chat-victim/{}", victim[0].id);
    assert!(store.get("chat-a", &escape).await.is_none());
    assert!(store.get("chat-a", "..%2Fchat-victim").await.is_none());
}
