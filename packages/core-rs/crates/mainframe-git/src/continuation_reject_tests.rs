use super::review::manifest_fingerprint;
use super::test_support::{Fixture, git, repo_state, write};
use super::*;

/// Bytes zlib cannot shrink, so the bundle stays as large as the file.
fn incompressible(len: usize) -> Vec<u8> {
    let mut state = 0x9E37_79B9_7F4A_7C15_u64;
    (0..len)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state.to_le_bytes()[0]
        })
        .collect()
}

async fn prepare_err(fx: &Fixture) -> ContinuationError {
    let advert = advertise_destination(&fx.server).await.unwrap();
    prepare_continuation(&fx.mac, &advert).await.unwrap_err()
}

type Setup = fn(&Fixture) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + '_>>;
type Expect = fn(&ContinuationError) -> bool;

#[tokio::test]
async fn refuses_sources_it_cannot_move_faithfully() {
    let cases: [(&str, Setup, Expect); 6] = [
        (
            "new symlink",
            |fx| {
                Box::pin(async {
                    std::os::unix::fs::symlink("a.txt", fx.mac.join("link")).unwrap();
                })
            },
            |e| matches!(e, ContinuationError::UnsupportedEntry { path, .. } if path == "link"),
        ),
        (
            "nested repository",
            |fx| {
                Box::pin(async {
                    write(&fx.mac, "nested/f.txt", "x\n").await;
                    git(&fx.mac.join("nested"), &["init", "-q"]).await;
                    git(
                        &fx.mac.join("nested"),
                        &[
                            "-c",
                            "user.name=t",
                            "-c",
                            "user.email=t@t",
                            "commit",
                            "-q",
                            "--allow-empty",
                            "-m",
                            "x",
                        ],
                    )
                    .await;
                })
            },
            |e| matches!(e, ContinuationError::UnsupportedEntry { path, .. } if path == "nested"),
        ),
        (
            "filtered path",
            |fx| {
                Box::pin(async {
                    write(&fx.mac, ".gitattributes", "*.bin filter=lfs\n").await;
                    write(&fx.mac, "data.bin", "x\n").await;
                })
            },
            |e| matches!(e, ContinuationError::UnsupportedEntry { .. }),
        ),
        (
            "merge in progress",
            |fx| {
                Box::pin(async {
                    git(&fx.mac, &["checkout", "-q", "-b", "side"]).await;
                    write(&fx.mac, "a.txt", "side\n").await;
                    git(&fx.mac, &["commit", "-q", "-am", "side"]).await;
                    git(&fx.mac, &["checkout", "-q", "main"]).await;
                    write(&fx.mac, "a.txt", "main\n").await;
                    git(&fx.mac, &["commit", "-q", "-am", "main"]).await;
                    let _ = tokio::process::Command::new("git")
                        .args(["merge", "side"])
                        .current_dir(&fx.mac)
                        .output()
                        .await;
                })
            },
            |e| matches!(e, ContinuationError::OperationInProgress("merge")),
        ),
        (
            "too many bytes to capture",
            |fx| {
                Box::pin(async {
                    let file = std::fs::File::create(fx.mac.join("huge.dat")).unwrap();
                    file.set_len(MAX_CAPTURE_BYTES + 1).unwrap();
                })
            },
            |e| matches!(e, ContinuationError::CaptureTooLarge { .. }),
        ),
        (
            "payload over the limit",
            |fx| {
                Box::pin(async {
                    tokio::fs::write(
                        fx.mac.join("big.dat"),
                        incompressible(MAX_PAYLOAD_BYTES + 1024),
                    )
                    .await
                    .unwrap();
                })
            },
            |e| matches!(e, ContinuationError::PayloadTooLarge { .. }),
        ),
    ];
    for (name, setup, expected) in cases {
        let fx = Fixture::new().await;
        setup(&fx).await;
        let before = repo_state(&fx.mac).await;
        let error = prepare_err(&fx).await;
        assert!(expected(&error), "{name}: {error:?}");
        assert_eq!(repo_state(&fx.mac).await, before, "{name}");
    }
}

#[tokio::test]
async fn refuses_unrelated_or_mismatched_destinations() {
    let fx = Fixture::new().await;
    let unrelated = DestinationAdvert {
        object_format: "sha1".into(),
        tips: vec!["0".repeat(40)],
    };
    let sha256 = DestinationAdvert {
        object_format: "sha256".into(),
        tips: vec![],
    };
    let not_root = fx.mac.join("sub");
    tokio::fs::create_dir(&not_root).await.unwrap();
    let advert = advertise_destination(&fx.server).await.unwrap();
    assert!(matches!(
        prepare_continuation(&fx.mac, &unrelated).await,
        Err(ContinuationError::NoCommonAncestor)
    ));
    assert!(matches!(
        prepare_continuation(&fx.mac, &sha256).await,
        Err(ContinuationError::ObjectFormatMismatch)
    ));
    assert!(matches!(
        prepare_continuation(&not_root, &advert).await,
        Err(ContinuationError::NotRepositoryRoot(_))
    ));
}

async fn prepared(fx: &Fixture) -> PreparedContinuation {
    write(&fx.mac, "new/c.txt", "new\n").await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    prepare_continuation(&fx.mac, &advert).await.unwrap()
}

#[tokio::test]
async fn rejects_bad_payloads_and_targets_without_touching_the_destination() {
    let fx = Fixture::new().await;
    let prepared = prepared(&fx).await;
    let payload = &prepared.payload;
    let fingerprint = payload.manifest.fingerprint.as_str();
    let mut forged = payload.clone();
    forged.manifest.worktree_tree = forged.manifest.index_tree.clone();
    forged.manifest.fingerprint = manifest_fingerprint(&forged.manifest);
    let ahead = ["commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "ahead"];
    let ahead = git(&fx.server, &ahead).await;
    let mut extra = payload.clone();
    let header = extra.bundle.windows(2).position(|w| w == b"\n-").unwrap();
    let line = format!("\n-{ahead} ahead");
    extra.bundle.splice(header..header, line.into_bytes());
    let before = repo_state(&fx.server).await;

    let target = fx.target("m1");
    let extra = import_continuation(&target, &extra, fingerprint).await;
    assert!(
        matches!(extra, Err(ContinuationError::InvalidPayload(_))),
        "{extra:?}"
    );
    let wrong = import_continuation(&target, payload, "0").await;
    assert!(matches!(wrong, Err(ContinuationError::FingerprintMismatch)));
    let forged_fp = forged.manifest.fingerprint.clone();
    let forged = import_continuation(&target, &forged, &forged_fp).await;
    assert!(
        matches!(forged, Err(ContinuationError::InvalidPayload(_))),
        "{forged:?}"
    );
    for bad in [
        fx.target("../x"),
        ContinuationTarget {
            worktree_dir: "../out".into(),
            ..fx.target("m1")
        },
    ] {
        let result = import_continuation(&bad, payload, fingerprint).await;
        assert!(matches!(result, Err(ContinuationError::InvalidTarget(_))));
    }
    assert!(!fx.server.join(".worktrees").exists());

    write(&fx.server, ".worktrees/move-m1/keep.txt", "mine\n").await;
    let taken = import_continuation(&target, payload, fingerprint).await;
    assert!(matches!(taken, Err(ContinuationError::TargetExists(_))));
    assert!(fx.moved_path("m1").join("keep.txt").exists());
    assert!(matches!(
        discard_continuation(&target, &payload.manifest.base, fingerprint).await,
        Err(ContinuationError::TargetExists(_))
    ));
    assert!(fx.moved_path("m1").join("keep.txt").exists());
    assert_eq!(repo_state(&fx.server).await, before);
}

#[tokio::test]
async fn needs_the_base_commit_at_the_destination() {
    let fx = Fixture::new().await;
    let prepared = prepared(&fx).await;
    let other = fx.server.with_file_name("other");
    tokio::fs::create_dir(&other).await.unwrap();
    git(&other, &["init", "-q"]).await;
    git(
        &other,
        &[
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            "x",
        ],
    )
    .await;
    let target = ContinuationTarget {
        repo_root: other.clone(),
        ..fx.target("m1")
    };
    let fingerprint = prepared.payload.manifest.fingerprint.clone();
    let result = import_continuation(&target, &prepared.payload, &fingerprint).await;
    assert!(
        matches!(result, Err(ContinuationError::NoCommonAncestor)),
        "{result:?}"
    );
    assert!(!other.join(".worktrees").exists());
}

#[tokio::test]
async fn removes_only_its_own_worktree_when_verification_fails() {
    let fx = Fixture::new().await;
    let prepared = prepared(&fx).await;
    write(&fx.server, ".git/info/exclude", "new/\n").await;
    let worktrees = git(&fx.server, &["worktree", "list", "--porcelain"]).await;
    let fingerprint = prepared.payload.manifest.fingerprint.clone();

    let result = import_continuation(&fx.target("m1"), &prepared.payload, &fingerprint).await;
    assert!(
        matches!(result, Err(ContinuationError::InvalidPayload(_))),
        "{result:?}"
    );
    assert!(!fx.server.join(".worktrees").exists());
    assert_eq!(
        git(&fx.server, &["worktree", "list", "--porcelain"]).await,
        worktrees
    );
    assert!(!fx.server.join(".git/worktrees/move-m1").exists());
}
