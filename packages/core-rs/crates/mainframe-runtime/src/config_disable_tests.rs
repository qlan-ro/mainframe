//! Turning the remote-access tunnel off, with or without forgetting its
//! credentials, is one atomic write (#438).

use super::persist::disable_tunnel_in;
use super::tests::stored;
use super::*;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use tempfile::tempdir;

#[test]
fn disabling_and_clearing_the_tunnel_keeps_everything_else() {
    let dir = tempdir().unwrap();
    fs::write(
        dir.path().join(CONFIG_FILE),
        r#"{"tunnel":true,"tunnelToken":"t","tunnelUrl":"https://x","authSecret":"kept"}"#,
    )
    .unwrap();
    disable_tunnel_in(dir.path(), true).unwrap();
    assert_eq!(
        stored(dir.path()),
        serde_json::json!({ "tunnel": false, "authSecret": "kept" })
    );
}

#[test]
fn disabling_without_clearing_keeps_the_credentials() {
    let dir = tempdir().unwrap();
    fs::write(
        dir.path().join(CONFIG_FILE),
        r#"{"tunnel":true,"tunnelToken":"t","tunnelUrl":"https://x"}"#,
    )
    .unwrap();
    disable_tunnel_in(dir.path(), false).unwrap();
    assert_eq!(
        stored(dir.path()),
        serde_json::json!({ "tunnel": false, "tunnelToken": "t", "tunnelUrl": "https://x" })
    );
}

/// A failed clear changes nothing on disk (#438): after a restart the daemon
/// and a reopened Settings both see the config the failure kept on screen,
/// never a disabled flag without its cleared credentials or the reverse.
#[test]
fn a_failed_disable_and_clear_leaves_the_file_as_it_was() {
    let dir = tempdir().unwrap();
    let original = r#"{"tunnel":true,"tunnelToken":"t","tunnelUrl":"https://x"}"#;
    fs::write(dir.path().join(CONFIG_FILE), original).unwrap();
    // A read-only directory refuses the atomic write's temporary file.
    fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o555)).unwrap();

    let result = disable_tunnel_in(dir.path(), true);

    fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o755)).unwrap();
    assert!(result.is_err());
    assert_eq!(
        fs::read_to_string(dir.path().join(CONFIG_FILE)).unwrap(),
        original
    );
    let reloaded: PartialMainframeConfig =
        serde_json::from_str(&fs::read_to_string(dir.path().join(CONFIG_FILE)).unwrap()).unwrap();
    assert_eq!(reloaded.tunnel, Some(true));
    assert_eq!(reloaded.tunnel_token.as_deref(), Some("t"));
}
