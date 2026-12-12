use super::*;
use std::fs;
use std::os::unix::fs::symlink;

#[tokio::test]
async fn global_symlink_is_readable_but_never_writable() {
    // Give this server a private home without changing other tests' global state.
    if std::env::var_os("MAINFRAME_TEST_PLAN").is_none() {
        let home = tempfile::tempdir().unwrap();
        let plans = home.path().join(".claude/plans");
        fs::create_dir_all(&plans).unwrap();
        let plan = plans.join("release.txt");
        fs::write(&plan, "release").unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "routes_files::scope::global_symlink_is_readable_but_never_writable",
            ])
            .env("HOME", home.path())
            .env("MAINFRAME_TEST_PLAN", plan)
            .status()
            .unwrap();
        assert!(status.success());
        return;
    }
    let (server, id, dir) = project_server().await;
    symlink(
        std::env::var_os("MAINFRAME_TEST_PLAN").unwrap(),
        dir.path().join("link.txt"),
    )
    .unwrap();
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
