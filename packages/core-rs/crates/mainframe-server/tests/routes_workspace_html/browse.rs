use super::*;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

async fn browse(server: &TestServer, dir: &Path, files: bool) -> Value {
    let response = Client::new()
        .get(server.http_url("/api/filesystem/browse"))
        .query(&json!({"path":dir, "includeFiles":files}))
        .send()
        .await
        .unwrap();
    data(response).await
}

async fn pick(server: &TestServer, root: &Path, names: &[&str]) -> PathBuf {
    let mut path = root.to_owned();
    for name in names {
        let listing = browse(server, &path, true).await;
        let entry = listing["entries"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["name"] == *name)
            .unwrap_or_else(|| panic!("missing {name} in {listing}"));
        path = PathBuf::from(entry["path"].as_str().unwrap());
    }
    path
}

async fn denied(server: &TestServer, project: &str, path: &Path) {
    for purpose in ["source", "preview"] {
        let request = json!({"purpose":purpose,"path":path,"projectId":project});
        failure(post(server, &request).await, StatusCode::FORBIDDEN).await;
    }
}

#[tokio::test]
async fn expanding_a_project_directory_alias_cannot_escape_to_external_html() {
    let (server, dir, _) = fixture().await;
    let project = dir.path().join("project");
    fs::create_dir(&project).unwrap();
    let id = server.create_project(project.to_str().unwrap()).await;
    symlink(dir.path(), project.join("reports")).unwrap();
    let path = pick(&server, &project, &["reports", "report.html"]).await;
    denied(&server, &id, &path).await;
}

#[tokio::test]
async fn blocked_external_directory_alias_cannot_grant_project_access() {
    let (server, dir, _) = fixture().await;
    let project = dir.path().join("project");
    fs::create_dir_all(project.join("nested")).unwrap();
    fs::write(project.join("nested/report.html"), "private").unwrap();
    let id = server.create_project(project.to_str().unwrap()).await;
    let blocked = dir.path().join(".gnupg");
    symlink(&project, &blocked).unwrap();
    let path = pick(&server, &blocked, &["nested", "report.html"]).await;
    denied(&server, &id, &path).await;
}

#[tokio::test]
async fn parent_segment_after_a_symlink_uses_the_actual_directory() {
    let (server, dir, _) = fixture().await;
    let project = dir.path().join("project");
    fs::create_dir(&project).unwrap();
    fs::write(project.join("report.html"), "inside").unwrap();
    let id = server.create_project(project.to_str().unwrap()).await;
    let nested = dir.path().join("nested");
    fs::create_dir(&nested).unwrap();
    symlink(nested, project.join("link")).unwrap();
    let root = project.join("link/..");
    let path = pick(&server, &root, &["report.html"]).await;
    denied(&server, &id, &path).await;
    assert_eq!(path, root.join("report.html"));
    let endpoint = format!("/api/projects/{id}/paths/resolve");
    let resolved = Client::new()
        .get(server.http_url(&endpoint))
        .query(&[("path", &path)])
        .send()
        .await
        .unwrap();
    let result = data(resolved).await;
    assert_eq!(
        result["absolute"],
        json!(dir.path().canonicalize().unwrap().join("report.html"))
    );
    assert_eq!(result["contained"], false);
}

#[tokio::test]
async fn ordinary_and_aliased_project_entries_keep_their_selected_paths() {
    let (server, dir, _) = fixture().await;
    let project = dir.path();
    let id = server.create_project(project.to_str().unwrap()).await;
    let folder = project.join("reports");
    let name = r"today\report.htm";
    fs::create_dir_all(folder.join("nested")).unwrap();
    fs::write(folder.join("nested").join(name), "inside").unwrap();
    let alias = r"latest\reports";
    symlink(&folder, project.join(alias)).unwrap();
    for first in ["reports", alias] {
        let path = pick(&server, project, &[first, "nested", name]).await;
        assert_eq!(path, project.join(first).join("nested").join(name));
        for purpose in ["source", "preview"] {
            let request = json!({"purpose":purpose,"path":path,"projectId":id});
            let result = data(post(&server, &request).await).await;
            assert_eq!(result["access"], "project");
            assert_eq!(result["absolutePath"], json!(path.canonicalize().unwrap()));
        }
    }
    let listing = browse(&server, &project.join(alias), false).await;
    assert_eq!(listing["path"], json!(folder.canonicalize().unwrap()));
    assert_eq!(
        listing["entries"][0]["path"],
        json!(folder.canonicalize().unwrap().join("nested"))
    );
}

#[tokio::test]
async fn external_alias_into_project_stays_read_only_and_cannot_escape_again() {
    let (server, dir, _) = fixture().await;
    let project = dir.path().join("project");
    fs::create_dir(&project).unwrap();
    fs::write(project.join("index.html"), "inside").unwrap();
    let id = server.create_project(project.to_str().unwrap()).await;
    let alias = dir.path().join("alias");
    symlink(&project, &alias).unwrap();
    symlink(dir.path(), project.join("reports")).unwrap();
    let path = pick(&server, &alias, &["index.html"]).await;
    let request = json!({"purpose":"source","path":path,"projectId":id});
    let source = data(post(&server, &request).await).await;
    assert_eq!(source["access"], "external");
    assert_eq!(source["content"], "inside");
    let path = pick(&server, &alias, &["reports", "report.html"]).await;
    denied(&server, &id, &path).await;
}

#[tokio::test]
async fn intermediate_external_directory_cannot_hide_a_blocked_path() {
    let (server, dir, _) = fixture().await;
    let project = dir.path().join("project");
    fs::create_dir(&project).unwrap();
    let id = server.create_project(project.to_str().unwrap()).await;
    let blocked = dir.path().join(".gnupg");
    fs::create_dir(&blocked).unwrap();
    symlink(&blocked, dir.path().join("alias")).unwrap();
    symlink(dir.path(), blocked.join("reports")).unwrap();
    let path = pick(&server, dir.path(), &["alias", "reports", "report.html"]).await;
    denied(&server, &id, &path).await;
}
