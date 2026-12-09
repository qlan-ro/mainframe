#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_db::DatabaseManager;
use mainframe_types::tags::TagColor;

use crate::support::{memory_db, new_chat};

fn v(items: &[&str]) -> Vec<String> {
    items.iter().map(|s| s.to_string()).collect()
}

fn sorted(mut items: Vec<String>) -> Vec<String> {
    items.sort();
    items
}

/// A project with `count` chats, returned with their ids.
fn chats(count: usize) -> (DatabaseManager, String, Vec<String>) {
    let (db, p) = memory_db();
    let ids = (0..count)
        .map(|_| db.chats.create(&new_chat(&p)).unwrap().id)
        .collect();
    (db, p, ids)
}

#[test]
fn upsert_normalizes_is_idempotent_and_keeps_the_first_colour() {
    let (db, _) = memory_db();
    let first = db.tags.upsert("  Feature  ", None).unwrap();
    assert_eq!(first.name, "feature");
    let second = db.tags.upsert("feature", Some(TagColor::Red)).unwrap();
    assert_eq!(second.color, first.color);
    assert_eq!(db.tags.list().unwrap().len(), 1);
}

#[test]
fn rename_merges_into_an_existing_tag_and_moves_its_chat_rows() {
    let (db, _, c) = chats(2);
    db.chat_tags
        .set_for_chat(&c[0], &v(&["feat"]), &db.tags)
        .unwrap();
    db.chat_tags
        .set_for_chat(&c[1], &v(&["feature"]), &db.tags)
        .unwrap();

    db.tags.rename("feat", "feature").unwrap();
    assert_eq!(db.tags.list().unwrap().len(), 1);
    for id in &c {
        assert_eq!(
            db.chat_tags.list_for_chat(id).unwrap(),
            v(&["feature"]),
            "{id}"
        );
    }

    db.tags.rename("feature", "feature").unwrap();
    assert_eq!(db.tags.list().unwrap().len(), 1, "rename to self");
    let err = db.tags.rename("feature", "has-pr").unwrap_err();
    assert!(err.to_string().to_lowercase().contains("reserved"));
}

#[test]
fn an_unknown_stored_colour_reads_as_the_names_palette_colour() {
    let (db, _) = memory_db();
    db.connection()
        .execute(
            "INSERT INTO tags (name, color, created_at) VALUES ('bug', 'mauve', 'now'), ('docs', 'teal', 'now')",
            [],
        )
        .unwrap();
    let colours: Vec<(String, TagColor)> = db
        .tags
        .list()
        .unwrap()
        .into_iter()
        .map(|tag| (tag.name, tag.color))
        .collect();
    assert_eq!(
        colours,
        vec![
            ("bug".to_string(), TagColor::Violet),
            ("docs".to_string(), TagColor::Teal),
        ]
    );
    assert_eq!(db.tags.get("bug").unwrap().unwrap().color, TagColor::Violet);
}

#[test]
fn set_for_chat_replaces_auto_creates_and_rolls_back_on_an_invalid_name() {
    let (db, _, c) = chats(1);
    db.chat_tags
        .set_for_chat(&c[0], &v(&["feature", "ui"]), &db.tags)
        .unwrap();
    assert_eq!(
        sorted(db.chat_tags.list_for_chat(&c[0]).unwrap()),
        v(&["feature", "ui"])
    );
    db.chat_tags
        .set_for_chat(&c[0], &v(&["bug"]), &db.tags)
        .unwrap();
    assert_eq!(db.chat_tags.list_for_chat(&c[0]).unwrap(), v(&["bug"]));
    assert!(db.tags.get("bug").unwrap().is_some(), "auto-created");

    let err = db
        .chat_tags
        .set_for_chat(&c[0], &v(&["ok-tag", "has-foo"]), &db.tags)
        .unwrap_err();
    assert!(err.to_string().to_lowercase().contains("reserved"));
    assert_eq!(db.chat_tags.list_for_chat(&c[0]).unwrap(), v(&["bug"]));
}

#[test]
fn chat_tags_filter_with_and_semantics_and_populate_every_read_path() {
    let (db, p, c) = chats(4);
    for (id, tags) in [
        (&c[0], v(&["feature", "ui"])),
        (&c[1], v(&["feature"])),
        (&c[2], v(&["bug"])),
    ] {
        db.chat_tags.set_for_chat(id, &tags, &db.tags).unwrap();
    }
    let filter = |tags: &[&str]| db.chat_tags.filter_chat_ids(&v(tags)).unwrap().map(sorted);
    assert_eq!(filter(&["feature", "ui"]), Some(v(&[&c[0]])));
    assert_eq!(filter(&["feature"]), Some(sorted(v(&[&c[0], &c[1]]))));
    assert_eq!(
        filter(&["feature", "feature"]),
        Some(sorted(v(&[&c[0], &c[1]]))),
        "dupes"
    );
    assert_eq!(filter(&[]), None);

    let map = db.chat_tags.bulk_for_chats(&c).unwrap();
    assert_eq!(
        map.get(&c[0]).cloned().map(sorted),
        Some(v(&["feature", "ui"]))
    );
    assert_eq!(map.get(&c[2]).cloned(), Some(v(&["bug"])));
    assert!(!map.contains_key(&c[3]), "untagged chat");
    assert!(db.chat_tags.bulk_for_chats(&[]).unwrap().is_empty());

    let got = db.chats.get(&c[0]).unwrap().unwrap().tags.map(sorted);
    assert_eq!(got, Some(v(&["feature", "ui"])), "get");
    let listed = db.chats.list(&p).unwrap();
    let tags_of = |id: &str| {
        listed
            .iter()
            .find(|chat| chat.id == id)
            .unwrap()
            .tags
            .clone()
    };
    assert_eq!(
        tags_of(&c[0]).map(sorted),
        Some(v(&["feature", "ui"])),
        "list"
    );
    assert_eq!(tags_of(&c[3]), Some(vec![]), "list untagged");

    let err = db
        .connection()
        .execute("DELETE FROM tags WHERE name = 'bug'", [])
        .unwrap_err();
    assert!(err.to_string().to_lowercase().contains("foreign key"));
}
