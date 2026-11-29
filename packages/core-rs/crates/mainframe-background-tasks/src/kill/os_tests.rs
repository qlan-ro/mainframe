use super::*;
use crate::identity::ProcessInfo;
use std::os::unix::fs::PermissionsExt;

#[tokio::test]
async fn pgrep_no_children_is_success() {
    assert!(discovery_diagnostic("#!/bin/sh\nexit 1\n").await.is_none());
}

#[tokio::test]
async fn pgrep_failure_becomes_a_descendant_diagnostic() {
    let error = discovery_diagnostic("#!/bin/sh\nexit 2\n").await.unwrap();
    assert!(!error.root_failed);
    assert!(error.detail.contains("pid 42: pgrep"));
}

#[tokio::test]
async fn discovery_failure_is_reported_after_root_signal_succeeds() {
    let error = discovery_diagnostic("#!/bin/sh\nprintf '43\\n'\n")
        .await
        .unwrap();
    assert!(!error.root_failed);
    assert!(
        error
            .detail
            .contains("pid 43: process identity could not be verified")
    );
}

async fn discovery_diagnostic(script: &str) -> Option<TreeKillError> {
    let dir = tempfile::tempdir().unwrap();
    let pgrep = dir.path().join("pgrep");
    std::fs::write(&pgrep, script).unwrap();
    std::fs::set_permissions(&pgrep, std::fs::Permissions::from_mode(0o700)).unwrap();
    let path = mainframe_runtime::ResolvedPath::from_value(dir.path().display().to_string());
    let process = crate::process::ProcessDeps::new(path.clone());
    let root = ProcessIdentity {
        pid: 42,
        started: "root".into(),
    };
    let recorded = root.clone();
    *process.inspect.lock_recover() = Arc::new(move |pid| {
        let identity = recorded.clone();
        Box::pin(async move {
            if pid == 42 {
                Ok(Some(ProcessInfo {
                    identity,
                    parent: 1,
                }))
            } else {
                Err(InspectionError)
            }
        })
    });

    let (tree, failures) = verified_tree(&process, &root, &path).await;
    assert_eq!(tree, [root]);
    let outcome = signal_verified(&tree, |_| async { Ok(true) }).await;
    combine_tree_errors(outcome, failures).err()
}
