//! FileCredentialStore: the on-disk shape and mode, malformed-file recovery, failed writes, and
//! keeping secrets out of logs.

use std::path::Path;

use serde_json::json;
use tempfile::tempdir;

use crate::credentials::{
    CredentialError, CredentialStore, Credentials, FileCredentialStore, redacted_json_error,
};

fn creds(value: serde_json::Value) -> Credentials {
    serde_json::from_value(value).unwrap()
}

fn file_names(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect()
}

#[tokio::test]
async fn credentials_persist_as_a_private_file_of_labelled_tokens() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("automation-credentials.json");
    let store = FileCredentialStore::load(path.clone()).await;
    assert_eq!(store.get("ado").await.unwrap(), None);

    // A pasted PAT has no refresh fields, and neither do files written before they existed.
    let pat = json!({"kind": "token", "token": "tok_1", "extra": {"organization": "qlan"}});
    let app = json!({"kind": "token", "token": "ghu", "refreshToken": "ghr", "expiresAt": 17});
    for (label, value) in [("ado", &pat), ("github", &app), ("notion", &pat)] {
        store.set(label, creds(value.clone())).await.unwrap();
    }
    store.delete("notion").await.unwrap();
    assert_eq!(store.labels().await, ["ado", "github"]);

    let on_disk: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    assert_eq!(on_disk, json!({"ado": pat, "github": app}));
    assert_eq!(
        file_names(dir.path()),
        ["automation-credentials.json"],
        "no temp file stays"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600, "got {mode:o}");
    }

    let reloaded = FileCredentialStore::load(path).await;
    assert_eq!(reloaded.get("ado").await.unwrap(), Some(creds(pat)));
    assert_eq!(reloaded.get("github").await.unwrap(), Some(creds(app)));
    assert_eq!(reloaded.get("notion").await.unwrap(), None);
}

#[tokio::test]
async fn a_malformed_file_is_moved_aside_before_the_store_starts_empty() {
    let dir = tempdir().unwrap();
    std::fs::write(dir.path().join("creds.json"), "{not json").unwrap();

    let store = FileCredentialStore::load(dir.path().join("creds.json")).await;
    assert!(store.labels().await.is_empty());
    let tok = creds(json!({"kind": "token", "token": "tok"}));
    store.set("github", tok.clone()).await.unwrap();
    assert_eq!(store.get("github").await.unwrap(), Some(tok));

    // The next write must not replace the only copy of the old credentials.
    let mut names = file_names(dir.path());
    names.retain(|name| name.starts_with("creds.json.invalid."));
    assert_eq!(names.len(), 1);
    let kept = std::fs::read_to_string(dir.path().join(&names[0])).unwrap();
    assert_eq!(kept, "{not json");
}

#[cfg(unix)]
#[tokio::test]
async fn a_malformed_file_that_cannot_be_moved_is_never_overwritten() {
    use std::os::unix::fs::PermissionsExt;

    let dir = tempdir().unwrap();
    // The recovery suffix exceeds NAME_MAX even when root bypasses directory permissions.
    let path = dir.path().join("c".repeat(250));
    let original = b"{broken";
    std::fs::write(&path, original).unwrap();
    let permissions = dir.path().metadata().unwrap().permissions();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o500)).unwrap();
    let store = FileCredentialStore::load(path.clone()).await;
    std::fs::set_permissions(dir.path(), permissions).unwrap();

    let tok = creds(json!({"kind": "token", "token": "tok"}));
    let read = store.get("github").await.map(|_| ());
    for outcome in [
        read,
        store.set("github", tok).await,
        store.delete("github").await,
    ] {
        assert!(
            matches!(outcome, Err(CredentialError::RecoveryRequired)),
            "{outcome:?}"
        );
    }
    assert_eq!(std::fs::read(path).unwrap(), original);
}

#[tokio::test]
async fn a_failed_write_leaves_the_live_credentials_unchanged() {
    let dir = tempdir().unwrap();
    let parent = dir.path().join("data");
    let store = FileCredentialStore::load(parent.join("creds.json")).await;
    // Its parent is now a regular file, so every persist fails.
    std::fs::write(&parent, "").unwrap();

    let tok = creds(json!({"kind": "token", "token": "tok"}));
    let failed = store.set("github", tok).await;
    assert!(matches!(failed, Err(CredentialError::Io(_))), "{failed:?}");
    assert_eq!(store.get("github").await.unwrap(), None);
}

#[test]
fn logged_credentials_and_parse_errors_carry_no_secret() {
    let held = creds(json!({
        "kind": "token", "token": "s3cret-token", "extra": {"password": "s3cret-extra"},
        "refreshToken": "s3cret-refresh", "expiresAt": 17
    }));
    let debug = format!("{held:?}");
    assert!(
        debug.contains("[redacted]") && !debug.contains("s3cret"),
        "leaked: {debug}"
    );

    let misplaced = r#"{"kind":"token","token":"t","expiresAt":"s3cret-token"}"#;
    let error = serde_json::from_str::<Credentials>(misplaced).unwrap_err();
    assert!(
        error.to_string().contains("s3cret"),
        "serde quotes the value"
    );
    let logged = redacted_json_error(&error);
    assert!(!logged.contains("s3cret"), "leaked: {logged}");
}
