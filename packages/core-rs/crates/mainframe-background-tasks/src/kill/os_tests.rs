use super::*;
use crate::identity::ProcessInfo;
use std::os::unix::fs::PermissionsExt;

#[tokio::test]
async fn discovery_failure_is_reported_after_root_signal_succeeds() {
    let dir = tempfile::tempdir().unwrap();
    let pgrep = dir.path().join("pgrep");
    std::fs::write(&pgrep, "#!/bin/sh\nprintf '43\\n'\n").unwrap();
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
    let error = combine_tree_errors(outcome, failures).unwrap_err();
    assert!(!error.root_failed);
    assert!(
        error
            .detail
            .contains("pid 43: process identity could not be verified")
    );
}
