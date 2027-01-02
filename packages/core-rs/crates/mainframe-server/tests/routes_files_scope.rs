use super::*;
use std::fs;
use std::os::unix::fs::{PermissionsExt, symlink};

#[tokio::test]
async fn global_symlink_is_readable_but_never_writable() {
    // Give this server a private home without changing other tests' global state.
    let Some(plan) = std::env::var_os("MAINFRAME_TEST_PLAN") else {
        let home = tempfile::tempdir().unwrap();
        let plans = home.path().join(".claude/plans");
        fs::create_dir_all(&plans).unwrap();
        let plan = plans.join("release.txt");
        fs::write(&plan, "release").unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "--nocapture",
                "routes_files::scope::global_symlink_is_readable_but_never_writable",
            ])
            .env("HOME", home.path())
            .env("MAINFRAME_TEST_PLAN", &plan)
            .status()
            .unwrap();
        assert!(status.success());
        assert!(
            plan.with_extension("passed").is_file(),
            "child test did not finish"
        );
        return;
    };
    let (server, id, dir) = project_server().await;
    let plan = std::path::PathBuf::from(plan);
    symlink(&plan, dir.path().join("link.txt")).unwrap();
    let route = format!("/api/projects/{id}/files");
    for (encoding, content) in [("", "release"), ("&encoding=base64", "cmVsZWFzZQ==")] {
        let (status, body) = get(&server, &format!("{route}?path=link.txt{encoding}")).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["data"]["content"], content);
        assert_eq!(body["data"]["contained"], false);
    }
    let response = reqwest::Client::new()
        .put(server.http_url(&route))
        .json(&json!({"path": "link.txt", "content": "changed"}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    fs::write(plan.with_extension("passed"), []).unwrap();
}

#[tokio::test]
async fn permission_denied_on_read_returns_forbidden_without_os_details() {
    let (server, id, dir) = project_server().await;
    let file = dir.path().join("hello.txt");
    fs::set_permissions(&file, fs::Permissions::from_mode(0o000)).unwrap();
    // Privileged test runners can read even mode 000 files.
    if fs::File::open(&file).is_ok() {
        return;
    }
    for route in file_routes(&server, &id, &dir, "hello.txt") {
        let (status, body) = get_url(&route).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        assert_eq!(body, json!({"success": false, "error": "Access denied"}));
    }
}

#[tokio::test]
async fn missing_project_file_is_distinct_from_an_escaped_or_dangling_link() {
    let (server, id, dir) = project_server().await;
    let outside = tempfile::tempdir().unwrap();
    symlink(outside.path(), dir.path().join("escape")).unwrap();
    symlink(outside.path().join("private"), dir.path().join("broken")).unwrap();
    fs::remove_file(dir.path().join("hello.txt")).unwrap();
    for (name, status, message) in [
        ("hello.txt", StatusCode::NOT_FOUND, "File not found"),
        ("gone/a.txt", StatusCode::NOT_FOUND, "File not found"),
        (
            "escape/private",
            StatusCode::FORBIDDEN,
            "Path outside project",
        ),
        ("broken", StatusCode::FORBIDDEN, "Path outside project"),
    ] {
        let (actual, body) = get(&server, &format!("/api/projects/{id}/files?path={name}")).await;
        assert_eq!(actual, status, "{name}");
        assert_eq!(body["error"], message);
    }
}

#[tokio::test]
async fn a_save_creates_a_deleted_file_again_but_only_inside_the_project() {
    let (server, id, dir) = project_server().await;
    let outside = tempfile::tempdir().unwrap();
    symlink(outside.path(), dir.path().join("escape")).unwrap();
    symlink(outside.path().join("private"), dir.path().join("broken")).unwrap();
    fs::remove_file(dir.path().join("hello.txt")).unwrap();
    let above = outside.path().join("above.txt");
    let route = server.http_url(&format!("/api/projects/{id}/files"));
    for (path, status) in [
        ("hello.txt", StatusCode::OK),
        ("gone/deep/a.txt", StatusCode::OK),
        ("escape/new.txt", StatusCode::FORBIDDEN),
        ("escape/gone/new.txt", StatusCode::FORBIDDEN),
        ("broken", StatusCode::FORBIDDEN),
        ("missing/../../above.txt", StatusCode::FORBIDDEN),
        (above.to_str().unwrap(), StatusCode::FORBIDDEN),
    ] {
        let put = reqwest::Client::new().put(&route);
        let save = put.json(&json!({ "path": path, "content": "mine" }));
        assert_eq!(save.send().await.unwrap().status(), status, "{path}");
        let saved = fs::read_to_string(dir.path().join(path)).ok();
        let expected = (status == StatusCode::OK).then_some("mine");
        assert_eq!(saved.as_deref(), expected, "{path}");
    }
    assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn picker_resolution_preserves_literal_names_and_follows_external_links() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let project = root.join("project");
    let alias = root.join("alias");
    let outside = root.join("notes.txt");
    fs::create_dir(&project).unwrap();
    symlink(&project, &alias).unwrap();
    fs::write(project.join(r"a\b.txt"), "literal").unwrap();
    fs::write(&outside, "external").unwrap();
    symlink(&outside, project.join("shortcut")).unwrap();
    let server = spawn_test_server(None).await;
    let id = server.create_project(alias.to_str().unwrap()).await;
    let endpoint = server.http_url(&format!("/api/projects/{id}/paths/resolve"));
    for (name, field, expected, contained) in [
        (r"a\b.txt", "relative", r"a\b.txt", true),
        ("shortcut", "absolute", outside.to_str().unwrap(), false),
    ] {
        let mut url = reqwest::Url::parse(&endpoint).unwrap();
        url.query_pairs_mut()
            .append_pair("path", project.join(name).to_str().unwrap());
        let (status, body) = get_url(url.as_str()).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["data"]["contained"], contained);
        assert_eq!(body["data"][field], expected);
    }
}

#[tokio::test]
async fn editor_disk_refuses_a_stale_save() {
    let (server, id, dir) = project_server().await;
    let route = server.http_url(&format!("/api/projects/{id}/files"));
    let send = |base: &str| {
        reqwest::Client::new()
            .put(&route)
            .json(&json!({"path":"hello.txt","content":"mine","base":base}))
            .send()
    };
    assert_eq!(send("old").await.unwrap().status(), StatusCode::CONFLICT);
    assert_eq!(
        fs::read_to_string(dir.path().join("hello.txt")).unwrap(),
        "hello world\n"
    );
    assert_eq!(
        send("hello world\n").await.unwrap().status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn editor_disk_protects_legacy_text() {
    let (server, id, dir) = project_server().await;
    let file = dir.path().join("hello.txt");
    fs::write(&file, b"caf\xe9").unwrap();
    let route = format!("/api/projects/{id}/files");
    let (_, body) = get(&server, &format!("{route}?path=hello.txt")).await;
    let res = reqwest::Client::new()
        .put(server.http_url(&route))
        .json(&json!({"path":"hello.txt","content":"caf�!","base":body["data"]["content"]}))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::CONFLICT);
    assert_eq!(fs::read(file).unwrap(), b"caf\xe9");
    assert_eq!(body["data"]["invalidUtf8"], true);
}

#[tokio::test]
async fn editor_disk_only_one_writer_can_replace_a_version() {
    let (server, id, dir) = project_server().await;
    let route = server.http_url(&format!("/api/projects/{id}/files"));
    let client = reqwest::Client::new();
    let save = |text: &str| {
        client
            .put(&route)
            .json(&json!({"path":"hello.txt","content":text,"base":"hello world\n"}))
            .send()
    };
    let (one, two) = tokio::join!(save("one"), save("two"));
    let statuses = [one.unwrap().status(), two.unwrap().status()];
    assert!(statuses.contains(&StatusCode::OK));
    assert!(statuses.contains(&StatusCode::CONFLICT));
    assert!(matches!(
        fs::read_to_string(dir.path().join("hello.txt"))
            .unwrap()
            .as_str(),
        "one" | "two"
    ));
}

#[tokio::test]
async fn editor_disk_requires_a_base_only_for_replacements() {
    let (server, id, dir) = project_server().await;
    let route = server.http_url(&format!("/api/projects/{id}/files"));
    let send = |body| reqwest::Client::new().put(&route).json(&body).send();
    let existing = json!({"path":"hello.txt","content":"mine"});
    let missing = json!({"path":"new.txt","content":"mine","base":"old"});
    assert_eq!(send(existing).await.unwrap().status(), StatusCode::CONFLICT);
    assert_eq!(
        fs::read_to_string(dir.path().join("hello.txt")).unwrap(),
        "hello world\n"
    );
    assert_eq!(send(missing).await.unwrap().status(), StatusCode::CONFLICT);
    assert!(!dir.path().join("new.txt").exists());
    let create = json!({"path":"new.txt","content":"mine"});
    assert_eq!(send(create).await.unwrap().status(), StatusCode::OK);
    assert_eq!(
        fs::read_to_string(dir.path().join("new.txt")).unwrap(),
        "mine"
    );
}

#[tokio::test]
async fn editor_disk_rejects_unreadable_sizes_before_saving() {
    let (server, id, dir) = project_server().await;
    let route = server.http_url(&format!("/api/projects/{id}/files"));
    for (name, mib) in [("note.txt", 2), ("page.HTML", 10)] {
        let path = dir.path().join(name);
        fs::write(&path, "old").unwrap();
        let limit = mib * 1024 * 1024;
        let send = |content: String| {
            reqwest::Client::new()
                .put(&route)
                .json(&json!({"path":name,"content":content,"base":"old"}))
                .send()
        };
        let oversized = "é".repeat(limit / 2) + "!";
        let rejected = send(oversized).await.unwrap();
        assert_eq!(rejected.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert!(rejected.text().await.unwrap().contains(&format!(
            "Shorten the file to {mib} MiB or less and try again."
        )));
        assert_eq!(fs::read_to_string(&path).unwrap(), "old");
        assert_eq!(
            send("a".repeat(limit)).await.unwrap().status(),
            StatusCode::OK
        );
    }
}
