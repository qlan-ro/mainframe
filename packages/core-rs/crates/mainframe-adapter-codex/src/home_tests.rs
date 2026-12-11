use super::*;
use std::fs;

#[test]
fn isolated_spawn_sets_home_and_owner_spawn_inherits_it() {
    let home = Path::new("/test/mainframe/codex-home");
    let isolated = crate::session::build_app_server_command("codex", None, "/usr/bin", Some(home));
    assert!(
        isolated
            .as_std()
            .get_envs()
            .any(|(key, value)| { key == "CODEX_HOME" && value == Some(home.as_os_str()) })
    );

    let owner = crate::session::build_app_server_command("codex", None, "/usr/bin", None);
    assert!(
        !owner
            .as_std()
            .get_envs()
            .any(|(key, _)| key == "CODEX_HOME")
    );
}

#[test]
fn provisioning_reuses_links_and_leaves_owner_home_alone() {
    let owner = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    let owner = owner.path().canonicalize().unwrap();
    fs::write(
        owner.join("config.toml"),
        "cli_auth_credentials_store = 'file'",
    )
    .unwrap();
    fs::write(owner.join("auth.fixture.lock"), "").unwrap();
    fs::create_dir(owner.join("skills")).unwrap();
    fs::create_dir(owner.join("sessions")).unwrap();
    fs::create_dir(owner.join("memories")).unwrap();

    let home = provision(&owner, data.path()).unwrap().unwrap();
    assert_eq!(provision(&owner, data.path()).unwrap(), Some(home.clone()));
    for name in ["config.toml", "skills", "auth.fixture.lock"] {
        assert_eq!(fs::read_link(home.join(name)).unwrap(), owner.join(name));
    }
    assert_eq!(fs::read_dir(&home).unwrap().count(), 3);
    assert_eq!(fs::read_dir(&owner).unwrap().count(), 5);
    assert_eq!(
        fs::read_to_string(owner.join("config.toml")).unwrap(),
        "cli_auth_credentials_store = 'file'"
    );
}

#[test]
fn non_file_credential_stores_use_owner_home() {
    let owner = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    for mode in ["auto", "keyring", "ephemeral"] {
        fs::write(
            owner.path().join("config.toml"),
            format!("cli_auth_credentials_store = '{mode}'"),
        )
        .unwrap();
        assert_eq!(provision(owner.path(), data.path()).unwrap(), None);
    }
    assert_eq!(fs::read_dir(data.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn transcript_lookup_uses_the_chat_store() {
    let isolated = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let root = isolated.path().join("sessions");
    fs::create_dir(&root).unwrap();
    let thread_id = "00000000-0000-0000-0000-000000000001";
    let rollout = root.join(format!("rollout-2026-12-11T00-00-00-{thread_id}.jsonl"));
    fs::write(&rollout, "").unwrap();
    let db = rusqlite::Connection::open(isolated.path().join("state_5.sqlite")).unwrap();
    db.execute_batch(
        "CREATE TABLE threads (id TEXT, agent_nickname TEXT, agent_role TEXT, rollout_path TEXT);",
    )
    .unwrap();
    db.execute(
        "INSERT INTO threads VALUES (?, 'Example', 'explorer', ?)",
        [thread_id, rollout.to_str().unwrap()],
    )
    .unwrap();
    use mainframe_types::transcript::TranscriptLocation;
    assert_eq!(
        crate::transcript::locate_in_home(thread_id, Some(isolated.path())).await,
        Some(TranscriptLocation::Present(
            rollout.canonicalize().unwrap().to_str().unwrap().into()
        ))
    );
    assert_ne!(
        crate::transcript::locate_in_home(thread_id, Some(other.path())).await,
        Some(TranscriptLocation::Present(
            rollout.canonicalize().unwrap().to_str().unwrap().into()
        ))
    );
}

fn owner_with(files: &[&str]) -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().canonicalize().unwrap();
    for name in files {
        fs::write(path.join(name), format!("# {name}")).unwrap();
    }
    (dir, path)
}

#[test]
fn switching_owner_homes_relinks_or_drops_every_entry() {
    let data = tempfile::tempdir().unwrap();
    let (_a, first) = owner_with(&["auth.json", "config.toml", "AGENTS.md", "auth.a.lock"]);
    let (_b, second) = owner_with(&["auth.json", "config.toml"]);
    let home = provision(&first, data.path()).unwrap().unwrap();
    provision(&second, data.path()).unwrap().unwrap();

    for (name, expected) in [
        ("auth.json", Some(second.join("auth.json"))),
        ("config.toml", Some(second.join("config.toml"))),
        ("AGENTS.md", None),
        ("auth.a.lock", None),
    ] {
        assert_eq!(fs::read_link(home.join(name)).ok(), expected, "{name}");
    }
    assert_eq!(fs::read_dir(&first).unwrap().count(), 4);
}

#[test]
fn a_real_entry_codex_made_later_is_kept() {
    let data = tempfile::tempdir().unwrap();
    let (_owner, owner) = owner_with(&["auth.json"]);
    let home = provision(&owner, data.path()).unwrap().unwrap();
    fs::create_dir(home.join("mcp-oauth-locks")).unwrap();
    fs::write(home.join("mcp-oauth-locks/server.lock"), "").unwrap();
    fs::create_dir(owner.join("mcp-oauth-locks")).unwrap();

    assert!(provision(&owner, data.path()).unwrap().is_some());
    assert!(home.join("mcp-oauth-locks/server.lock").exists());
    assert!(
        fs::symlink_metadata(home.join("mcp-oauth-locks"))
            .unwrap()
            .is_dir()
    );
}

#[test]
fn a_local_auth_json_stops_provisioning() {
    for (case, owner_files) in [
        ("owner signed in", &["auth.json"][..]),
        ("owner signed out", &[]),
    ] {
        let data = tempfile::tempdir().unwrap();
        let (_owner, owner) = owner_with(owner_files);
        let home = provision(&owner, data.path()).unwrap().unwrap();
        let _ = fs::remove_file(home.join("auth.json"));
        fs::write(home.join("auth.json"), "another account").unwrap();

        assert!(provision(&owner, data.path()).is_err(), "{case}");
        for name in owner_files {
            assert_eq!(
                fs::read_to_string(owner.join(name)).unwrap(),
                format!("# {name}"),
                "{case}"
            );
        }
    }
}

#[test]
fn the_owner_instruction_override_wins_in_a_provisioned_home() {
    let data = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let (_owner, owner) = owner_with(&["AGENTS.md", "AGENTS.override.md"]);
    let home = provision(&owner, data.path()).unwrap().unwrap();

    let files = crate::context_files::collect_codex_context_files(
        project.path().to_str().unwrap(),
        Some(&home),
    );
    assert_eq!(files.global.len(), 1);
    assert_eq!(files.global[0].content, "# AGENTS.override.md");
}
