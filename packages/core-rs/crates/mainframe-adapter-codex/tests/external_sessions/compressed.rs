use super::*;
use async_compression::tokio::write::ZstdEncoder;
use tokio::io::AsyncWriteExt;

async fn compress(path: &std::path::Path) -> PathBuf {
    let target = path.with_extension("jsonl.zst");
    let mut encoder = ZstdEncoder::new(Vec::new());
    encoder.write_all(&fs::read(path).unwrap()).await.unwrap();
    encoder.shutdown().await.unwrap();
    fs::write(&target, encoder.into_inner()).unwrap();
    fs::remove_file(path).unwrap();
    target
}

#[tokio::test]
async fn compressed_rollouts_preserve_discovery_metadata_and_prompt() {
    let (_g, root) = setup().await;
    for (id, cwd) in [
        (1, PROJECT.to_string()),
        (2, format!("{PROJECT}/nested")),
        (3, "/other".to_string()),
    ] {
        let path = write_rollout(
            &root,
            &RolloutSpec {
                id: uuid(id),
                cwd,
                branch: Some("feature".to_string()),
                user_messages: vec!["Fix the parser".to_string()],
                raw_trailing: vec!["{broken json".to_string()],
                ..Default::default()
            },
        );
        compress(&path).await;
    }
    let page = list_external_sessions(&PROJECT.into(), &[], None, None, Some(&deps(&root))).await;
    assert_eq!(page.total, 2);
    for session in page.sessions {
        assert!([uuid(1), uuid(2)].contains(&session.session_id));
        assert!(session.cwd.unwrap().starts_with(PROJECT));
        assert_eq!(session.git_branch.as_deref(), Some("feature"));
        assert_eq!(session.first_prompt.as_deref(), Some("Fix the parser"));
    }
}

#[tokio::test]
async fn malformed_compressed_rollouts_are_skipped() {
    let (_g, root) = setup().await;
    let path = root
        .path()
        .join(format!("rollout-today-{}.jsonl.zst", uuid(9)));
    fs::write(path, b"not zstd").unwrap();
    let page = list_external_sessions(&PROJECT.into(), &[], None, None, Some(&deps(&root))).await;
    assert_eq!(page.total, 0);
}

#[tokio::test]
async fn compressed_prompt_scan_is_bounded_after_decompression() {
    let (_g, root) = setup().await;
    let path = write_rollout(
        &root,
        &RolloutSpec {
            id: uuid(4),
            cwd: PROJECT.to_string(),
            user_messages: vec![
                format!(
                    "<environment_context>{}</environment_context>",
                    "x".repeat(200_000)
                ),
                "Outside the prefix".to_string(),
            ],
            ..Default::default()
        },
    );
    compress(&path).await;
    let page = list_external_sessions(&PROJECT.into(), &[], None, None, Some(&deps(&root))).await;
    assert_eq!(page.total, 1);
    assert_eq!(page.sessions[0].first_prompt, None);
}
