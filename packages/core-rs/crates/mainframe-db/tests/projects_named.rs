#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_db::{DatabaseManager, DbError, NewNamedProject};
use mainframe_types::chat::ProjectKind;

use crate::support::{memory_db, new_chat};

fn named(db: &DatabaseManager, id: &str, folders: &[&str]) -> String {
    let folders: Vec<String> = folders.iter().map(|f| f.to_string()).collect();
    let project = db
        .projects
        .create_named(&NewNamedProject {
            request_id: None,
            id,
            name: id,
            managed_path: &format!("/managed/{id}"),
            folders: &folders,
        })
        .unwrap();
    project.id
}

fn path_of(db: &DatabaseManager, id: &str) -> String {
    db.projects.get(id).unwrap().unwrap().path
}

#[test]
fn a_named_project_runs_in_its_first_folder_else_its_managed_directory() {
    let (db, _) = memory_db();
    let bare = named(&db, "bare", &[]);
    let linked = named(&db, "linked", &["/work/b", "/work/a"]);

    let fetched = db.projects.get(&bare).unwrap().unwrap();
    assert_eq!(
        (fetched.path.as_str(), fetched.kind),
        ("/managed/bare", ProjectKind::Named)
    );
    assert_eq!(path_of(&db, &linked), "/work/b");
    assert_eq!(
        db.projects.folders(&linked).unwrap(),
        ["/work/b", "/work/a"]
    );

    db.projects
        .set_folders(&linked, &["/work/a".to_string()])
        .unwrap();
    assert_eq!(path_of(&db, &linked), "/work/a");
    db.projects.set_folders(&linked, &[]).unwrap();
    assert_eq!(path_of(&db, &linked), "/managed/linked");
    let listed = db.projects.list().unwrap();
    let in_list = listed.iter().find(|p| p.id == linked).unwrap();
    assert_eq!(
        in_list.path, "/managed/linked",
        "list derives the same path"
    );
}

#[test]
fn one_folder_serves_several_projects_without_taking_the_legacy_path() {
    let (db, _) = memory_db();
    let north = named(&db, "north", &["/shared/studio"]);
    let studio = named(&db, "studio", &["/shared/studio"]);
    assert!(
        db.projects.get_by_path("/shared/studio").unwrap().is_none(),
        "a link is not a registered path"
    );
    let legacy = db.projects.create("/shared/studio", None).unwrap();
    assert_eq!(legacy.kind, ProjectKind::Path);

    db.projects.set_folders(&north, &[]).unwrap();

    assert_eq!(db.projects.folders(&studio).unwrap(), ["/shared/studio"]);
    assert_eq!(path_of(&db, &legacy.id), "/shared/studio");
    let by_path = db.projects.get_by_path("/shared/studio").unwrap().unwrap();
    assert_eq!(by_path.id, legacy.id);
}

#[test]
fn a_path_project_refuses_folder_links() {
    let (db, project) = memory_db();
    let err = db
        .projects
        .set_folders(&project, &["/elsewhere".to_string()])
        .unwrap_err();
    assert!(matches!(err, DbError::Invalid(_)), "{err:?}");
    assert!(db.projects.folders(&project).unwrap().is_empty());
    assert_eq!(path_of(&db, &project), "/project");
}

#[test]
fn removing_a_named_project_drops_its_links_and_chats_only() {
    let (db, _) = memory_db();
    let gone = named(&db, "gone", &["/shared/x"]);
    let kept = named(&db, "kept", &["/shared/x"]);
    db.chats.create(&new_chat(&gone)).unwrap();

    db.projects.remove(&gone).unwrap();

    assert!(db.projects.folders(&gone).unwrap().is_empty());
    assert!(db.chats.list(&gone).unwrap().is_empty());
    assert_eq!(db.projects.folders(&kept).unwrap(), ["/shared/x"]);
}
