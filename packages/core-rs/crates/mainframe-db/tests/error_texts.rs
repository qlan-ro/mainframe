#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

//! Golden texts and status classes for the `DbError`s REST routes answer with.
//! The tag route returns these messages verbatim, so the strings are wire
//! contract.

use mainframe_db::DbError;
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::http_status::{HttpStatus, StatusKind};
use mainframe_types::tags::TagColor;

use crate::support::memory_db;

#[test]
fn db_errors_carry_their_wire_text_and_status_class() {
    let (db, _) = memory_db();
    let cases: [(&str, DbError, &str, StatusKind); 6] = [
        (
            "short tag name",
            db.tags.upsert("a", None).unwrap_err(),
            "Tag name too short (min 2 chars).",
            StatusKind::BadRequest,
        ),
        (
            "invalid rename target",
            db.tags.rename("rust", "Not Valid!").unwrap_err(),
            "Tag name must use lowercase letters, numbers, or hyphens only.",
            StatusKind::BadRequest,
        ),
        (
            "recolour missing tag",
            db.tags.set_color("ghost", TagColor::Red).unwrap_err(),
            "Tag not found: ghost",
            StatusKind::NotFound,
        ),
        (
            "remove missing tag",
            db.tags.remove("ghost").unwrap_err(),
            "Tag not found: ghost",
            StatusKind::NotFound,
        ),
        (
            "remove scratch project",
            db.projects.remove(NO_PROJECT_ID).unwrap_err(),
            "cannot remove the hidden scratch project",
            StatusKind::BadRequest,
        ),
        (
            "worker failure",
            DbError::Worker("unavailable"),
            "database worker unavailable",
            StatusKind::Internal,
        ),
    ];
    for (name, err, text, kind) in cases {
        assert_eq!(
            (err.to_string(), err.status_kind()),
            (text.to_string(), kind),
            "{name}"
        );
    }
}
