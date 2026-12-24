use super::*;

#[test]
fn registry_roundtrips_through_the_file() {
    let dir = std::env::temp_dir().join(format!("mf-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = dir.join("remote-daemons.json");
    let metas = vec![DaemonMeta {
        id: "studio".into(),
        kind: "remote".into(),
        label: "Studio".into(),
        host: "studio.example.com".into(),
        device: None,
        paired: None,
        scheme: None,
    }];
    write_registry(&p, &metas).unwrap();
    let back = read_registry(&p).unwrap();
    assert_eq!(back.len(), 1);
    assert_eq!(back[0].id, "studio");
}

#[test]
fn registry_contains_no_token_field() {
    let dir = std::env::temp_dir().join(format!("mf-test-notoken-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = dir.join("remote-daemons.json");
    let metas = vec![DaemonMeta {
        id: "vault".into(),
        kind: "remote".into(),
        label: "Vault".into(),
        host: "vault.example.com".into(),
        device: None,
        paired: None,
        scheme: None,
    }];
    write_registry(&p, &metas).unwrap();
    let raw = std::fs::read_to_string(&p).unwrap();
    assert!(
        !raw.contains("token"),
        "registry JSON must not contain any 'token' field; got: {raw}"
    );
}

#[test]
fn read_registry_reads_pre_change_entries_with_no_scheme_key() {
    let dir = std::env::temp_dir().join(format!("mf-test-prechange-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = dir.join("remote-daemons.json");
    let json = r#"[
        {"id":"a","kind":"remote","label":"A","host":"a.example.com"},
        {"id":"b","kind":"remote","label":"B","host":"b.example.com"}
    ]"#;
    std::fs::write(&p, json).unwrap();
    let back = read_registry(&p).unwrap();
    assert_eq!(back.len(), 2);
    assert_eq!(back[0].scheme, None);
    assert_eq!(back[1].scheme, None);
}

#[test]
fn upsert_survives_a_scheme_of_http() {
    let dir = std::env::temp_dir().join(format!("mf-test-upsert-scheme-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let data_dir = dir.to_str().unwrap().to_string();

    let meta = DaemonMeta {
        id: "loopback".into(),
        kind: "remote".into(),
        label: "Loopback".into(),
        host: "127.0.0.1:31500".into(),
        device: None,
        paired: None,
        scheme: Some("http".into()),
    };
    daemons_upsert(Some(data_dir.clone()), meta).unwrap();

    let list = daemons_list(Some(data_dir)).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].scheme, Some("http".to_string()));
}

#[test]
fn a_none_scheme_leaves_no_scheme_key_in_the_written_json() {
    let dir = std::env::temp_dir().join(format!("mf-test-noschemekey-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = dir.join("remote-daemons.json");
    let metas = vec![DaemonMeta {
        id: "tunnel".into(),
        kind: "remote".into(),
        label: "Tunnel".into(),
        host: "tunnel.example.com".into(),
        device: None,
        paired: None,
        scheme: None,
    }];
    write_registry(&p, &metas).unwrap();
    let raw = std::fs::read_to_string(&p).unwrap();
    assert!(
        !raw.contains("scheme"),
        "registry JSON must omit 'scheme' when absent; got: {raw}"
    );
}

#[test]
fn read_registry_returns_empty_on_missing_file() {
    let p = std::env::temp_dir().join(format!("mf-test-missing-{}.json", std::process::id()));
    // Ensure the file definitely doesn't exist.
    let _ = std::fs::remove_file(&p);
    let back = read_registry(&p).unwrap();
    assert!(back.is_empty());
}

#[test]
fn resolve_registry_path_uses_suffix() {
    let p = resolve_registry_path(Some("/tmp/mf-data".into()));
    assert!(
        p.to_str().unwrap().ends_with("remote-daemons.json"),
        "expected path ending in remote-daemons.json, got: {}",
        p.display()
    );
}

#[test]
fn upsert_replaces_existing_entry() {
    // Use a unique subdirectory so this test is isolated from others.
    let dir = std::env::temp_dir().join(format!("mf-test-upsert-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let data_dir = dir.to_str().unwrap().to_string();

    let v1 = DaemonMeta {
        id: "alpha".into(),
        kind: "remote".into(),
        label: "Old Label".into(),
        host: "old.example.com".into(),
        device: None,
        paired: None,
        scheme: None,
    };
    // First upsert: inserts a new entry.
    daemons_upsert(Some(data_dir.clone()), v1).unwrap();

    let v2 = DaemonMeta {
        id: "alpha".into(),
        kind: "remote".into(),
        label: "New Label".into(),
        host: "new.example.com".into(),
        device: None,
        paired: None,
        scheme: None,
    };
    // Second upsert: same id → must replace, not append.
    daemons_upsert(Some(data_dir.clone()), v2).unwrap();

    let list = daemons_list(Some(data_dir)).unwrap();
    assert_eq!(list.len(), 1, "upsert must replace, not append");
    assert_eq!(list[0].id, "alpha");
    assert_eq!(list[0].label, "New Label");
    assert_eq!(list[0].host, "new.example.com");
}

fn remote(id: &str) -> DaemonMeta {
    DaemonMeta {
        id: id.into(),
        kind: "remote".into(),
        label: id.into(),
        host: format!("{id}.example.com"),
        device: None,
        paired: None,
        scheme: None,
    }
}

#[test]
fn a_save_leaves_the_old_list_whole_until_the_new_one_replaces_it() {
    let dir = std::env::temp_dir().join(format!("mf-test-replace-{}", std::process::id()));
    let p = dir.join("remote-daemons.json");
    write_registry(&p, &[remote("studio")]).unwrap();
    let old = std::fs::File::open(&p).unwrap();

    write_registry(&p, &[remote("studio"), remote("den")]).unwrap();

    let old: Vec<DaemonMeta> = serde_json::from_reader(old).unwrap();
    assert_eq!(old, [remote("studio")], "the old file was written over");
    assert_eq!(
        read_registry(&p).unwrap(),
        [remote("studio"), remote("den")]
    );
    let files = std::fs::read_dir(&dir).unwrap().count();
    assert_eq!(files, 1, "a temporary file was left behind");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_list_that_cannot_be_read_is_an_error_and_is_never_replaced() {
    let dir = std::env::temp_dir().join(format!("mf-test-unreadable-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let p = dir.join("remote-daemons.json");
    let data_dir = Some(dir.to_str().unwrap().to_string());
    std::fs::write(&p, r#"[{"id":"studio""#).unwrap();

    assert!(daemons_list(data_dir.clone()).is_err());
    assert!(daemons_upsert(data_dir.clone(), remote("den")).is_err());
    assert!(daemons_remove(data_dir.clone(), "den".into()).is_err());
    assert_eq!(std::fs::read_to_string(&p).unwrap(), r#"[{"id":"studio""#);

    std::fs::write(&p, "").unwrap();
    daemons_upsert(data_dir.clone(), remote("den")).unwrap();
    assert_eq!(daemons_list(data_dir).unwrap(), [remote("den")]);
    let _ = std::fs::remove_dir_all(dir);
}
