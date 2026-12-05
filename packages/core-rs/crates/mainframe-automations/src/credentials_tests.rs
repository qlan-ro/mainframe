//! FileCredentialStore: set/get/delete/labels, 0600 perms, atomic
//! temp+rename persistence, malformed-file recovery, Debug redaction.

use std::collections::BTreeMap;

use tempfile::tempdir;

use crate::credentials::{CredentialKind, CredentialStore, Credentials, FileCredentialStore};

fn token_creds(token: &str) -> Credentials {
    Credentials {
        kind: CredentialKind::Token,
        token: token.to_string(),
        extra: None,
        refresh_token: None,
        expires_at: None,
    }
}

#[tokio::test]
async fn set_get_delete_labels_round_trip() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("automation-credentials.json");
    let store = FileCredentialStore::load(path).await;

    assert_eq!(store.get("github").await, None);
    assert!(store.labels().await.is_empty());

    store
        .set("github", token_creds("ghp_secret"))
        .await
        .unwrap();
    store
        .set("notion", token_creds("ntn_secret"))
        .await
        .unwrap();

    assert_eq!(store.get("github").await, Some(token_creds("ghp_secret")));
    assert_eq!(store.labels().await, vec!["github", "notion"]);

    store.delete("github").await.unwrap();
    assert_eq!(store.get("github").await, None);
    assert_eq!(store.labels().await, vec!["notion"]);
}

#[tokio::test]
async fn persists_across_reload_in_node_compatible_shape() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("automation-credentials.json");

    let store = FileCredentialStore::load(path.clone()).await;
    let creds = Credentials {
        kind: CredentialKind::Token,
        token: "tok_1".to_string(),
        extra: Some(BTreeMap::from([(
            "organization".to_string(),
            "qlan".to_string(),
        )])),
        refresh_token: None,
        expires_at: None,
    };
    store.set("ado", creds.clone()).await.unwrap();
    drop(store);

    // The on-disk format is a label→Credentials record with kind:"token";
    // existing credential files under <dataDir> must keep loading.
    let raw: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(raw["ado"]["kind"], "token");
    assert_eq!(raw["ado"]["token"], "tok_1");
    assert_eq!(raw["ado"]["extra"]["organization"], "qlan");

    let reloaded = FileCredentialStore::load(path).await;
    assert_eq!(reloaded.get("ado").await, Some(creds));
}

#[cfg(unix)]
#[tokio::test]
async fn credential_file_is_mode_0600() {
    use std::os::unix::fs::PermissionsExt;

    let dir = tempdir().unwrap();
    let path = dir.path().join("automation-credentials.json");
    let store = FileCredentialStore::load(path.clone()).await;
    store.set("github", token_creds("s3cret")).await.unwrap();

    let mode = std::fs::metadata(&path).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600, "expected 0600, got {:o}", mode & 0o777);
}

#[tokio::test]
async fn no_stray_temp_file_left_behind() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("automation-credentials.json");
    let store = FileCredentialStore::load(path).await;
    store.set("github", token_creds("s3cret")).await.unwrap();

    let entries: Vec<String> = std::fs::read_dir(dir.path())
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(entries, vec!["automation-credentials.json"]);
}

#[tokio::test]
async fn a_malformed_file_is_moved_aside_before_the_store_starts_empty() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("automation-credentials.json");
    std::fs::write(&path, "{not json").unwrap();

    let store = FileCredentialStore::load(path).await;
    assert!(store.labels().await.is_empty());
    store.set("github", token_creds("tok")).await.unwrap();
    assert_eq!(store.get("github").await, Some(token_creds("tok")));

    // The next write must not replace the only copy of the old credentials.
    let aside: Vec<String> = std::fs::read_dir(dir.path())
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with("automation-credentials.json.invalid."))
        .collect();
    assert_eq!(aside.len(), 1);
    let kept = std::fs::read_to_string(dir.path().join(&aside[0])).unwrap();
    assert_eq!(kept, "{not json");
}

#[tokio::test]
async fn a_failed_write_leaves_the_live_credentials_unchanged() {
    let dir = tempdir().unwrap();
    // The store's parent is a regular file, so every persist fails.
    let blocker = dir.path().join("blocker");
    std::fs::write(&blocker, "").unwrap();
    let store = FileCredentialStore::load(blocker.join("creds.json")).await;

    assert!(store.set("github", token_creds("tok")).await.is_err());
    assert_eq!(store.get("github").await, None);
}

#[test]
fn debug_never_prints_secret_material() {
    let creds = Credentials {
        kind: CredentialKind::Token,
        token: "ghp_supersecret".to_string(),
        extra: Some(BTreeMap::from([(
            "password".to_string(),
            "hunter2".to_string(),
        )])),
        refresh_token: Some("ghr_refreshsecret".to_string()),
        expires_at: Some(1_700_000_000_000),
    };
    let debug = format!("{creds:?}");
    assert!(!debug.contains("ghp_supersecret"), "leaked token: {debug}");
    assert!(!debug.contains("hunter2"), "leaked extra value: {debug}");
    assert!(
        !debug.contains("ghr_refreshsecret"),
        "leaked refresh token: {debug}"
    );
    assert!(debug.contains("[redacted]"));
}

#[tokio::test]
async fn a_pre_refresh_credential_file_deserializes_unchanged() {
    // Credentials persisted before refresh_token/expires_at existed carry
    // neither field — the new fields must default rather than fail to parse.
    let dir = tempdir().unwrap();
    let path = dir.path().join("automation-credentials.json");
    std::fs::write(
        &path,
        serde_json::json!({
            "github": {"kind": "token", "token": "ghp_old"}
        })
        .to_string(),
    )
    .unwrap();

    let store = FileCredentialStore::load(path).await;

    assert_eq!(store.get("github").await, Some(token_creds("ghp_old")));
}

#[test]
fn a_logged_parse_error_never_quotes_the_rejected_value() {
    let err = serde_json::from_str::<Credentials>(
        r#"{"kind":"token","token":"t","expiresAt":"ghp_supersecret"}"#,
    )
    .unwrap_err();
    assert!(
        err.to_string().contains("ghp_supersecret"),
        "serde quotes it"
    );
    let logged = crate::credentials::redacted_json_error(&err);
    assert!(!logged.contains("ghp_supersecret"), "leaked: {logged}");
}

#[cfg(unix)]
#[tokio::test]
async fn failed_recovery_preserves_original_after_write_access_returns() {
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

    assert!(matches!(
        store.set("github", token_creds("fixture")).await,
        Err(crate::credentials::CredentialError::RecoveryRequired)
    ));
    assert!(store.delete("github").await.is_err());
    assert_eq!(std::fs::read(path).unwrap(), original);
}
