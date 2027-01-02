use super::*;
use mainframe_types::{chat::NewChat, chat_patch::ChatPatch};

#[tokio::test]
async fn active_worktree_and_main_checkout_keep_distinct_access() {
    let (server, dir, _) = fixture().await;
    let project = server.create_project(dir.path().to_str().unwrap()).await;
    let worktree = dir.path().join("worktree");
    fs::create_dir(&worktree).unwrap();
    fs::write(worktree.join(".git"), "").unwrap();
    fs::write(worktree.join("report.html"), "worktree report").unwrap();
    let chat = worktree_chat(&server, &project, &worktree).await;
    let mut request =
        json!({"projectId":project,"chatId":chat,"purpose":"preview","path":"report.html"});
    let pending = data(post(&server, &request).await).await;
    for (base, access, html) in [
        (dir.path(), "external", "<p>report</p>"),
        (worktree.as_path(), "worktree", "worktree report"),
    ] {
        request["path"] = json!(base.join("report.html"));
        request["purpose"] = json!("source");
        let source = data(post(&server, &request).await).await;
        assert_eq!(source["access"], access);
        assert_eq!(source["content"], html);
        request["purpose"] = json!("preview");
        let grant = data(post(&server, &request).await).await;
        assert_eq!(grant["access"], access);
        assert!(
            redeem(&server, &grant)
                .await
                .text()
                .await
                .unwrap()
                .contains(html)
        );
    }
    server
        .ctx
        .core
        .db
        .call(move |db| {
            db.chats.update(
                &chat,
                &ChatPatch {
                    worktree_path: Some(None),
                    ..Default::default()
                },
            )?;
            Ok(())
        })
        .await
        .unwrap();
    failure(redeem(&server, &pending).await, StatusCode::CONFLICT).await;
}

#[cfg(unix)]
#[tokio::test]
async fn aliases_cannot_escape_or_bypass_blocked_paths_and_extensions() {
    use std::os::unix::fs::symlink;
    let (server, dir, _) = fixture().await;
    let base = dir.path();
    let project = base.join("project");
    fs::create_dir(&project).unwrap();
    let id = server.create_project(project.to_str().unwrap()).await;
    fs::create_dir(base.join(".gnupg")).unwrap();
    fs::write(base.join(".gnupg/hidden.html"), "hidden").unwrap();
    fs::write(base.join("data.txt"), "text").unwrap();
    symlink(base.join("report.html"), project.join("escape.html")).unwrap();
    symlink(base.join("report.html"), base.join(".gnupg/alias.html")).unwrap();
    symlink(base.join(".gnupg/hidden.html"), base.join("alias.html")).unwrap();
    symlink(base.join("data.txt"), base.join("text.html")).unwrap();
    for purpose in ["preview", "source"] {
        for path in [
            "project/escape.html",
            ".gnupg/alias.html",
            "alias.html",
            "text.html",
        ] {
            let request = json!({"purpose":purpose,"path":base.join(path),"projectId":id});
            failure(post(&server, &request).await, StatusCode::FORBIDDEN).await;
        }
        let relative = json!({"purpose":purpose,"path":"../report.html","projectId":id});
        failure(post(&server, &relative).await, StatusCode::FORBIDDEN).await;
        let missing = json!({"purpose":purpose,"path":"missing.html","projectId":id});
        failure(post(&server, &missing).await, StatusCode::NOT_FOUND).await;
    }
}

#[tokio::test]
async fn source_and_preview_share_the_exact_html_size_boundary() {
    let (server, dir, request) = fixture().await;
    let project = server.create_project(dir.path().to_str().unwrap()).await;
    let scoped = json!({"path":"report.html","projectId":project});
    for size in [2_097_153, 10_485_760, 10_485_761] {
        let start = "<h1>start</h1><!--";
        let end = "--><p>end</p>";
        let html = format!("{start}{}{end}", "x".repeat(size - start.len() - end.len()));
        fs::write(dir.path().join("report.html"), &html).unwrap();
        for mut target in [request.clone(), scoped.clone()] {
            for purpose in ["source", "preview"] {
                target["purpose"] = json!(purpose);
                let response = post(&server, &target).await;
                if size > 10_485_760 {
                    assert_eq!(
                        failure(response, StatusCode::PAYLOAD_TOO_LARGE).await,
                        "File too large (max 10 MB)"
                    );
                    continue;
                }
                let result = data(response).await;
                if purpose == "source" {
                    assert!(result["content"] == html);
                } else {
                    let text = redeem(&server, &result).await.text().await.unwrap();
                    assert!(text.contains("<h1>start</h1>") && text.contains("<p>end</p>"));
                }
            }
        }
    }
}

async fn worktree_chat(server: &TestServer, project: &str, worktree: &std::path::Path) -> String {
    let project_id = project.to_owned();
    let wt = worktree.to_str().unwrap().to_owned();
    server
        .ctx
        .core
        .db
        .call(move |db| {
            let chat = db.chats.create(&NewChat {
                project_id,
                adapter_id: "claude".into(),
                ..Default::default()
            })?;
            db.chats.update(
                &chat.id,
                &ChatPatch {
                    worktree_path: Some(Some(wt)),
                    ..Default::default()
                },
            )?;
            Ok(chat.id)
        })
        .await
        .unwrap()
}
