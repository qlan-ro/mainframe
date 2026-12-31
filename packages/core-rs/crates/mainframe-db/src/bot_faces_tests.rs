use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::NewProjectBot;
use tempfile::TempDir;

use crate::{BotCreate, DatabaseManager};

fn open() -> (TempDir, DatabaseManager) {
    let dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::open(&dir.path().join("mainframe.db")).unwrap();
    (dir, db)
}

fn project(db: &DatabaseManager, name: &str) -> String {
    let path = format!("/tmp/faces-{name}");
    db.projects.create(&path, None).unwrap().id
}

fn coordinator(db: &DatabaseManager, project: &str) -> String {
    let bots = db.project_bots.directory(project).unwrap().bots;
    bots[0].face.as_str().to_owned()
}

fn specialist(db: &DatabaseManager, project: &str, name: &str) -> (String, String) {
    let bot = NewProjectBot {
        name: name.into(),
        adapter_id: "claude".into(),
        ..Default::default()
    };
    let BotCreate::Created(bot) = db.project_bots.create(project, &bot).unwrap() else {
        panic!("{name} is free")
    };
    (bot.id, bot.face.as_str().to_owned())
}

#[test]
fn a_new_bot_gets_the_face_its_project_uses_least() {
    let (_dir, db) = open();
    let (busy, quiet) = (project(&db, "busy"), project(&db, "quiet"));
    assert_eq!(coordinator(&db, &busy), "pip");
    let made: Vec<_> = ["Ash", "Birch", "Cedar", "Dogwood", "Elm"]
        .map(|name| specialist(&db, &busy, name))
        .into();
    let faces: Vec<_> = made.iter().map(|(_, face)| &**face).collect();
    assert_eq!(faces, ["nova", "milo", "dash", "sunny", "pip"]);

    assert_eq!(coordinator(&db, &quiet), "nova");
    assert_eq!(specialist(&db, &quiet, "Fir").1, "pip");

    db.project_bots.remove_bot(&busy, &made[2].0).unwrap();
    assert_eq!(specialist(&db, &busy, "Ginkgo").1, "dash");
}

#[test]
fn neighbouring_coordinators_differ_and_the_personal_assistant_is_sunny() {
    let (_dir, db) = open();
    assert_eq!(coordinator(&db, NO_PROJECT_ID), "sunny");
    assert_eq!(specialist(&db, NO_PROJECT_ID, "Wren").1, "pip");
    let first = project(&db, "one");
    let mut faces = vec![coordinator(&db, &first)];
    specialist(&db, &first, "Ash");
    for name in ["two", "three", "four", "five", "six"] {
        faces.push(coordinator(&db, &project(&db, name)));
    }
    assert_eq!(faces, ["pip", "nova", "milo", "dash", "sunny", "pip"]);
}
