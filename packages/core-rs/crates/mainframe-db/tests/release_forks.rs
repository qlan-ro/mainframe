#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use mainframe_db::{DatabaseManager, NewNamedProject};
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::private_fork::NewPrivateFork;

use crate::support::{memory_db, new_chat};

fn imported(db: &DatabaseManager, project: &str, request: &str) -> String {
    let fork = NewPrivateFork {
        continuation: None,
        request_id: request.into(),
        title: "Launch".into(),
        rows: Vec::new(),
    };
    let made = db.chats.create_private_fork(&new_chat(project), &fork);
    made.unwrap().chat.id
}

#[test]
fn forks_and_their_side_chats_leave_and_everything_else_stays() {
    let (db, other) = memory_db();
    db.projects
        .create_named(&NewNamedProject {
            request_id: None,
            id: "team",
            name: "Team",
            managed_path: "/managed/team",
            folders: &["/first".into()],
        })
        .unwrap();
    let fork = imported(&db, "team", "req-1");
    let parent = db.chats.get(&fork).unwrap().unwrap();
    let side = db.chats.find_or_create_side_chat(&parent).unwrap().0.id;
    let moved = imported(&db, "team", "move:1");
    let own = db.chats.create(&new_chat("team")).unwrap().id;
    let elsewhere = imported(&db, &other, "req-1");

    let mut released = db.chats.release_private_forks("team").unwrap();
    released.sort();
    let mut expected = vec![fork.clone(), side];
    expected.sort();
    assert_eq!(released, expected);
    assert!(db.chats.release_private_forks("team").unwrap().is_empty());
    let home = |id: &str| db.chats.get(id).unwrap().unwrap().project_id;
    assert_eq!(home(&fork), NO_PROJECT_ID);
    assert_eq!([home(&moved), home(&own)], ["team", "team"]);
    assert_eq!(home(&elsewhere), other);

    db.projects
        .set_folders("team", &["/second".into()])
        .unwrap();
    db.projects.remove("team").unwrap();
    let kept = db.chats.get(&fork).unwrap().unwrap();
    assert_eq!(kept.bound_project_path.as_deref(), Some("/first"));
}

#[test]
fn a_lost_managed_folder_is_still_in_use_by_a_released_fork() {
    let (db, _) = memory_db();
    db.projects
        .create_named(&NewNamedProject {
            request_id: None,
            id: "team",
            name: "Team",
            managed_path: "/managed/team",
            folders: &[],
        })
        .unwrap();
    imported(&db, "team", "req-1");
    assert!(!db.projects.managed_path_in_use("team").unwrap());
    db.chats.release_private_forks("team").unwrap();
    assert!(db.projects.managed_path_in_use("team").unwrap());
}
