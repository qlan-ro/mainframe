//! File, search, launch and language server routes in the folder picked for a session that is not
//! sent yet: a linked folder of the project, or a worktree of one.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use mainframe_types::launch::LaunchProcessStatus;
use reqwest::Method;
use serde_json::{Value, json};

use crate::git_fixture;
use crate::support::helpers::{init_repo, run_git};
use crate::support::{TestServer, spawn_test_server};

/// A project with the folders `site` and `print`, a worktree of `print`, and a
/// repository that is not part of the project. Each holds its own `<name>.txt`,
/// `where.txt` and launch configuration.
struct Shop {
    server: TestServer,
    id: String,
    site: String,
    print: String,
    /// As the worktree listing spells it.
    worktree: String,
    outside: String,
    _dirs: Vec<tempfile::TempDir>,
}

fn furnish(folder: &Path, name: &str) {
    std::fs::write(folder.join(format!("{name}.txt")), name).unwrap();
    std::fs::write(folder.join("where.txt"), format!("this is {name}")).unwrap();
    std::fs::create_dir(folder.join(".mainframe")).unwrap();
    let config = json!({ "version": "1", "configurations": [{
        "name": name, "runtimeExecutable": "/bin/sh",
        "runtimeArgs": ["-c", "touch started; exec sleep 100"]
    }]});
    std::fs::write(folder.join(".mainframe/launch.json"), config.to_string()).unwrap();
    let bin = folder.join("node_modules/.bin");
    std::fs::create_dir_all(&bin).unwrap();
    let server = bin.join("typescript-language-server");
    std::fs::write(&server, "#!/bin/sh\ntouch served\nexec cat\n").unwrap();
    std::fs::set_permissions(server, PermissionsExt::from_mode(0o755)).unwrap();
}

impl Shop {
    async fn open() -> Self {
        let server = spawn_test_server(None).await;
        let (site, print, outside) = (init_repo(), init_repo(), init_repo());
        let parent = tempfile::tempdir().unwrap();
        let tree = parent.path().join("tree");
        let add = ["worktree", "add", "-b", "wt", tree.to_str().unwrap()];
        run_git(print.path(), &add);
        furnish(site.path(), "site");
        furnish(print.path(), "print");
        furnish(&tree, "tree");
        furnish(outside.path(), "outside");
        let path = |dir: &tempfile::TempDir| dir.path().to_str().unwrap().to_owned();
        let mut shop = Self {
            server,
            id: String::new(),
            site: path(&site),
            print: path(&print),
            worktree: String::new(),
            outside: path(&outside),
            _dirs: vec![site, print, outside, parent],
        };
        let named = json!({ "name": "Shop", "folders": [shop.site, shop.print] });
        let created = shop.send(Method::POST, "/api/projects/named", &[], named);
        shop.id = created.await.1["data"]["id"].as_str().unwrap().to_owned();
        let print = [("folder", shop.print.as_str())];
        let (_, listed) = shop.get("git/worktrees", &print).await;
        let listed = &listed["data"]["worktrees"][0]["path"];
        shop.worktree = listed.as_str().unwrap().to_owned();
        shop
    }

    async fn send(
        &self,
        method: Method,
        path: &str,
        query: &[(&str, &str)],
        body: Value,
    ) -> (u16, Value) {
        let url = reqwest::Url::parse_with_params(&self.server.http_url(path), query).unwrap();
        let mut request = reqwest::Client::new().request(method, url);
        if !body.is_null() {
            request = request.json(&body);
        }
        let response = request.send().await.unwrap();
        (response.status().as_u16(), response.json().await.unwrap())
    }

    async fn call(&self, method: Method, route: &str, query: &[(&str, &str)]) -> (u16, Value) {
        let path = format!("/api/projects/{}/{route}", self.id);
        self.send(method, &path, query, Value::Null).await
    }

    async fn get(&self, route: &str, query: &[(&str, &str)]) -> (u16, Value) {
        self.call(Method::GET, route, query).await
    }

    async fn save(&self, scope: Value) -> u16 {
        let mut body = json!({ "path": "saved.txt", "content": "mine" });
        let scope = scope.as_object().unwrap().clone();
        body.as_object_mut().unwrap().extend(scope);
        let path = format!("/api/projects/{}/files", self.id);
        self.send(Method::PUT, &path, &[], body).await.0
    }

    fn holding(&self, file: &str) -> Vec<&str> {
        let folders = [&self.site, &self.print, &self.worktree, &self.outside];
        let holds = |folder: &&String| PathBuf::from(folder).join(file).exists();
        let holding = folders.into_iter().filter(holds);
        holding.map(String::as_str).collect()
    }

    /// Waits until a process has left `file` behind.
    async fn left(&self, file: &str) -> Vec<&str> {
        let left = async || !self.holding(file).is_empty();
        let (wait, step) = (Duration::from_secs(5), Duration::from_millis(10));
        let left = mainframe_runtime::test_support::poll_until(wait, step, left);
        left.await.unwrap();
        self.holding(file)
    }

    async fn open_language_server(&self, query: &[(&str, &str)]) -> u16 {
        let path = format!("/lsp/{}/typescript", self.id);
        let url = reqwest::Url::parse_with_params(&self.server.http_url(&path), query).unwrap();
        let request = reqwest::Client::new()
            .get(url)
            .header("connection", "upgrade")
            .header("upgrade", "websocket")
            .header("sec-websocket-version", "13")
            .header("sec-websocket-key", "dGhlIHNhbXBsZSBub25jZQ==");
        request.send().await.unwrap().status().as_u16()
    }

    fn launch_status(&self, folder: &str, name: &str) -> Option<LaunchProcessStatus> {
        let launches = self
            .server
            .ctx
            .infra
            .launch_registry
            .get(&self.id, folder)?;
        Some(launches.get_status(name))
    }
}

const READS: [(&str, &[(&str, &str)]); 6] = [
    ("tree", &[("path", ".")]),
    ("search/files", &[("q", ".txt")]),
    ("files-list", &[]),
    ("files", &[("path", "where.txt")]),
    ("search/content", &[("q", "this is"), ("path", ".")]),
    ("paths/resolve", &[("path", "where.txt")]),
];

#[tokio::test]
async fn files_are_found_read_and_saved_in_the_picked_folder_only() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "files_are_found_read_and_saved_in_the_picked_folder_only",
    ) {
        return;
    }
    let shop = Shop::open().await;
    for (folder, name, kind) in [
        (&shop.print, "print", "project"),
        (&shop.worktree, "tree", "worktree"),
    ] {
        let real = std::fs::canonicalize(folder).unwrap();
        let resolved = json!({
            "relative": "where.txt", "absolute": real.join("where.txt"),
            "baseKind": kind, "basePath": real, "contained": true
        });
        for (route, query) in READS {
            let query = [query, &[("folder", folder.as_str())]].concat();
            let (status, body) = shop.get(route, &query).await;
            assert_eq!(status, 200, "{route}: {body}");
            let seen = match route {
                "paths/resolve" => body["data"] == resolved,
                "files" | "search/content" => body.to_string().contains(&format!("this is {name}")),
                _ => body.to_string().contains(&format!("{name}.txt")),
            };
            assert!(seen, "{route} in {name}: {body}");
        }
        assert_eq!(shop.save(json!({ "folder": folder })).await, 200);
        assert_eq!(shop.holding("saved.txt"), [folder]);
        std::fs::remove_file(Path::new(folder).join("saved.txt")).unwrap();
    }
}

#[tokio::test]
async fn a_launch_of_an_unsent_session_runs_in_the_picked_folder_only() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_launch_of_an_unsent_session_runs_in_the_picked_folder_only",
    ) {
        return;
    }
    let shop = Shop::open().await;
    for (folder, name) in [(&shop.print, "print"), (&shop.worktree, "tree")] {
        let picked = [("folder", folder.as_str())];
        let (_, configs) = shop.get("launch/configs", &picked).await;
        assert_eq!(configs["data"][0]["name"], name);

        let start = format!("launch/{name}/start");
        let unsent = [picked[0], ("unsentSession", "true")];
        let (status, body) = shop.call(Method::POST, &start, &unsent).await;
        assert_eq!(status, 200, "{body}");
        assert_eq!(shop.left("started").await, [folder]);
        std::fs::remove_file(Path::new(folder).join("started")).unwrap();

        // A server outlives its worktree, and can still be seen and stopped.
        if folder == &shop.worktree {
            let remove = ["worktree", "remove", "--force", folder];
            run_git(Path::new(&shop.print), &remove);
            assert_eq!(shop.get("launch/configs", &picked).await.0, 400);
            assert_eq!(shop.call(Method::POST, &start, &unsent).await.0, 400);
        }
        let (_, status) = shop.get("launch/status", &picked).await;
        assert_eq!(status["data"]["statuses"][name], "running");
        // The client compares this path with its own as text.
        assert_eq!(status["data"]["effectivePath"], json!(folder));

        let stop = format!("launch/{name}/stop");
        assert_eq!(shop.call(Method::POST, &stop, &picked).await.0, 200);
        let stopped = Some(LaunchProcessStatus::Stopped);
        assert_eq!(shop.launch_status(folder, name), stopped);
    }
}

#[tokio::test]
async fn each_picked_folder_gets_its_own_language_server() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "each_picked_folder_gets_its_own_language_server",
    ) {
        return;
    }
    let shop = Shop::open().await;
    for folder in [&shop.print, &shop.worktree] {
        let picked = [("folder", folder.as_str())];
        assert_eq!(shop.open_language_server(&picked).await, 101);
        assert_eq!(shop.left("served").await, [folder]);
        std::fs::remove_file(Path::new(folder).join("served")).unwrap();
    }
    shop.server.ctx.infra.lsp_manager.shutdown_all().await;
}

#[tokio::test]
async fn a_folder_outside_the_project_is_refused_before_anything_happens() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_folder_outside_the_project_is_refused_before_anything_happens",
    ) {
        return;
    }
    let shop = Shop::open().await;
    let outside = shop.outside.as_str();
    for scope in [
        vec![("folder", outside)],
        vec![("folder", "")],
        vec![("folder", shop.print.as_str()), ("chatId", "c1")],
    ] {
        let launches: [(&str, &[(&str, &str)]); 2] =
            [("launch/status", &[]), ("launch/configs", &[])];
        for (route, query) in READS.into_iter().chain(launches) {
            let query = [query, &scope].concat();
            let (status, body) = shop.get(route, &query).await;
            assert_eq!(status, 400, "{route} {scope:?}: {body}");
            assert_eq!(body["data"], Value::Null);
        }
        for action in ["start", "stop"] {
            for name in ["outside", "print", "site"] {
                let route = format!("launch/{name}/{action}");
                let (status, body) = shop.call(Method::POST, &route, &scope).await;
                assert_eq!(status, 400, "{route} {scope:?}: {body}");
            }
        }
        let body: serde_json::Map<_, _> = scope
            .iter()
            .map(|(key, value)| ((*key).to_owned(), json!(value)))
            .collect();
        assert_eq!(shop.save(Value::Object(body)).await, 400);
        assert_eq!(shop.open_language_server(&scope).await, 400);
    }
    assert_eq!(shop.save(json!({ "folder": 5 })).await, 400);
    assert!(shop.holding("saved.txt").is_empty());
    assert!(shop.holding("started").is_empty());
    assert!(shop.holding("served").is_empty());
    assert_eq!(shop.launch_status(outside, "outside"), None);
}
