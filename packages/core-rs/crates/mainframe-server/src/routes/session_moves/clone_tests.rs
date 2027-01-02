use super::*;
use crate::routes::session_moves::{Services, router_with};
use mainframe_git::GitNetwork;
use mainframe_runtime::test_support::poll_until;
use std::time::Duration;

const ADDRESS: &str = "https://example.com/team/app.git";
const CLONE_ID: &str = "clone_123456789012345678901";

/// The destination, reaching [`ADDRESS`] as `settings` say.
async fn reaching(pair: &Pair, settings: Vec<String>) -> RouteClient {
    let services = Services {
        network: GitNetwork::with_config(settings),
        ..Services::default()
    };
    let app = router_with(services).with_state(pair.dest.ctx.clone());
    RouteClient::serve(pair.dest.ctx.clone(), app).await
}

async fn settled(dest: &RouteClient) -> Value {
    let status = format!("GET /api/projects/clones/{CLONE_ID}");
    let (wait, step) = (Duration::from_secs(20), Duration::from_millis(20));
    let over = async || dest.data(&status, "").await["status"] != "running";
    assert!(poll_until(wait, step, over).await.is_ok());
    dest.data(&status, "").await
}

#[tokio::test]
async fn a_worker_without_the_project_clones_it_and_receives_the_move() {
    let pair = Pair::start().await;
    let address = "https://james:s3cret@example.com/team/app.git";
    let remote = format!("GET {}/remote", pair.origin);
    let none = pair.source.data(&remote, "").await;
    assert!(none["remote"].is_null() && none["reason"].is_string());
    git(&pair.mac, &["remote", "add", "origin", address]);
    let found = pair.source.data(&remote, "").await;
    assert_eq!(found["remote"], json!({"name":"origin","url":ADDRESS}));
    let chat = pair.origin.trim_end_matches("/move");
    let project = pair.source.data(&format!("GET {chat}"), "").await["projectId"].take();
    let project = project.as_str().unwrap();
    let by_project = format!("GET /api/projects/{project}/clone-source");
    assert_eq!(pair.source.data(&by_project, "").await, found);

    let published = format!("url.file://{}.insteadOf={ADDRESS}", pair.mac.display());
    let allow = "protocol.file.allow=always".to_owned();
    let dest = reaching(&pair, vec![published, allow]).await;
    let real = pair.server.with_file_name("cloned");
    let linked = pair.server.with_file_name("linked");
    std::os::unix::fs::symlink(real.parent().unwrap(), &linked).unwrap();
    let folder = linked.join("cloned");
    let body = json!({"cloneId":CLONE_ID,"url":ADDRESS,"folder":folder,"name":"App"});
    let start = "POST /api/projects/clones";
    assert_eq!(dest.data(start, &body).await["status"], "running");
    assert_eq!(dest.data(start, &body).await["id"], CLONE_ID);
    let done = settled(&dest).await;
    assert_eq!(done["status"], "done", "{done}");
    let project = done["projectId"].as_str().unwrap();
    let read = format!("GET /api/projects/{project}");
    assert_eq!(pair.dest.data(&read, "").await["path"], json!(real));
    let advertise = format!("GET /api/projects/{project}/continuations");
    let advert = dest.data(&advertise, "").await;
    let review = format!("POST {}/review", pair.origin);
    let review = pair.source.data(&review, &advert).await;
    assert_eq!(review["git"]["commits"]["total"], 0);

    let listed = pair.dest.data("GET /api/projects", "").await;
    assert_eq!(listed.as_array().unwrap().len(), 2, "{listed}");

    let mut other = body.clone();
    other["folder"] = json!("/somewhere/else");
    assert_eq!(dest.send(start, other).await.0, 409);
}

#[tokio::test]
async fn a_clone_into_a_folder_registered_through_a_link_reuses_its_project() {
    let pair = Pair::start().await;
    let published = format!("url.file://{}.insteadOf={ADDRESS}", pair.mac.display());
    let allow = "protocol.file.allow=always".to_owned();
    let dest = reaching(&pair, vec![published, allow]).await;
    let real = pair.server.with_file_name("cloned");
    let link = pair.server.with_file_name("linked");
    std::fs::create_dir(&real).unwrap();
    std::os::unix::fs::symlink(&real, &link).unwrap();
    let link = link.to_string_lossy().into_owned();
    let db = &pair.dest.ctx.core.db;
    let project = db.call(move |db| db.projects.create(&link, None));
    let project = project.await.unwrap();

    let body = json!({"cloneId":CLONE_ID,"url":ADDRESS,"folder":real});
    dest.data("POST /api/projects/clones", &body).await;

    assert_eq!(settled(&dest).await["projectId"], json!(project.id));
}

#[tokio::test]
async fn a_clone_becomes_the_folder_of_the_project_that_had_none() {
    let pair = Pair::start().await;
    let published = format!("url.file://{}.insteadOf={ADDRESS}", pair.mac.display());
    let allow = "protocol.file.allow=always".to_owned();
    let dest = reaching(&pair, vec![published, allow]).await;
    let named = pair.dest.ctx.core.db.call(|db| {
        db.projects.create_named(&mainframe_db::NewNamedProject {
            request_id: None,
            id: "shared",
            name: "App",
            managed_path: "/managed/app",
            folders: &[],
        })
    });
    named.await.unwrap();
    let folder = pair.server.with_file_name("cloned");
    let body = json!({"cloneId":CLONE_ID,"url":ADDRESS,"folder":folder,"projectId":"shared"});
    dest.data("POST /api/projects/clones", &body).await;
    assert_eq!(settled(&dest).await["projectId"], "shared");
    let (folders, listed) = pair
        .dest
        .ctx
        .core
        .db
        .call(|db| {
            Ok::<_, mainframe_db::DbError>((db.projects.folders("shared")?, db.projects.list()?))
        })
        .await
        .unwrap();
    assert_eq!(folders, [folder.to_string_lossy()]);
    assert!(
        listed
            .iter()
            .filter(|p| Path::new(&p.path) == folder)
            .count()
            == 1
    );
}

#[tokio::test]
async fn a_clone_explains_what_went_wrong_and_can_be_cancelled() {
    let pair = Pair::start().await;
    let start = "POST /api/projects/clones";
    let folder = pair.server.with_file_name("cloned");
    let body = |url: &str, folder: &Path| json!({"cloneId":CLONE_ID,"url":url,"folder":folder});
    let missing = "url.file:///nowhere.insteadOf=https://example.com/team/app.git";
    let settings = vec![missing.to_owned(), "protocol.file.allow=always".to_owned()];
    for (folder, reason) in [(&pair.server, "folderNotEmpty"), (&folder, "noAccess")] {
        let dest = reaching(&pair, settings.clone()).await;
        dest.data(start, body(ADDRESS, folder)).await;
        let failed = settled(&dest).await;
        assert_eq!(failed["failure"]["reason"], reason, "{failed}");
    }
    let stuck = vec![
        "url.ssh://example.com/.insteadOf=https://example.com/".to_owned(),
        "core.sshCommand=sleep 60 #".to_owned(),
    ];
    let dest = reaching(&pair, stuck).await;
    for url in [
        "file:///srv/app",
        "--upload-pack=x",
        "http://example.com/app",
    ] {
        assert_eq!(dest.send(start, body(url, &folder)).await.0, 400, "{url}");
    }
    let relative = body(ADDRESS, Path::new("app"));
    assert_eq!(dest.send(start, relative).await.0, 400);
    dest.data(start, body(ADDRESS, &folder)).await;
    let cancel = format!("POST /api/projects/clones/{CLONE_ID}/cancel");
    dest.data(&cancel, "").await;
    assert_eq!(settled(&dest).await["status"], "cancelled");
    assert!(!folder.exists());
}

#[tokio::test]
async fn a_clone_adds_its_folder_to_the_project_that_had_no_code() {
    let pair = Pair::start().await;
    let published = format!("url.file://{}.insteadOf={ADDRESS}", pair.mac.display());
    let allow = "protocol.file.allow=always".to_owned();
    let dest = reaching(&pair, vec![published, allow]).await;
    let named = json!({"name":"Storefront"});
    let project = pair.dest.data("POST /api/projects/named", named).await["id"].clone();
    let read = format!("GET /api/projects/{}", project.as_str().unwrap());
    assert_eq!(pair.dest.data(&read, "").await["git"], false);

    let folder = pair.server.with_file_name("cloned");
    let start = "POST /api/projects/clones";
    let mut body =
        json!({"cloneId":CLONE_ID,"url":ADDRESS,"folder":folder,"projectId":pair.project});
    assert_eq!(
        dest.send(start, &body).await.0,
        409,
        "a folder's own project"
    );
    body["projectId"] = project.clone();
    dest.data(start, &body).await;
    let done = settled(&dest).await;
    assert_eq!(done["projectId"], project, "{done}");

    let after = pair.dest.data(&read, "").await;
    assert_eq!(
        (&after["git"], &after["path"]),
        (&json!(true), &json!(folder))
    );
    assert_eq!(after["name"], "Storefront");
    let listed = pair.dest.data("GET /api/projects", "").await;
    assert_eq!(listed.as_array().unwrap().len(), 2, "{listed}");
}
