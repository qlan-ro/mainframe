//! `html_previews` (migration 38): previews published with `html_render`.
//! Rows are immutable. The id is derived from the chat and the content, so a
//! retried publish finds the row the first attempt wrote.

use std::rc::Rc;

use mainframe_types::html_preview::HtmlPreview;
use rusqlite::{Connection, OptionalExtension as _, Row, params};

use crate::DbError;

/// How [`HtmlPreviewsRepository::publish`] ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PublishOutcome {
    /// A new row was written.
    Stored(HtmlPreview),
    /// The chat already holds this preview; nothing was written.
    Existing(HtmlPreview),
    /// Storing it would take the chat past its byte budget.
    OverBudget { used: usize },
}

#[derive(Clone)]
pub struct HtmlPreviewsRepository {
    db: Rc<Connection>,
}

fn row_to_preview(row: &Row<'_>) -> rusqlite::Result<HtmlPreview> {
    let bytes: i64 = row.get(4)?;
    Ok(HtmlPreview {
        id: row.get(0)?,
        chat_id: row.get(1)?,
        title: row.get(2)?,
        html: row.get(3)?,
        bytes: usize::try_from(bytes).unwrap_or_default(),
        created_at: row.get(5)?,
    })
}

const SELECT: &str = "SELECT id, chat_id, title, html, bytes, created_at FROM html_previews";

impl HtmlPreviewsRepository {
    #[must_use]
    pub fn new(db: Rc<Connection>) -> Self {
        Self { db }
    }

    /// Stores `preview` unless its chat already holds it, in one transaction
    /// so two publishes cannot both pass the budget check.
    pub fn publish(
        &self,
        preview: &HtmlPreview,
        chat_budget: usize,
    ) -> Result<PublishOutcome, DbError> {
        let tx = self.db.unchecked_transaction()?;
        let existing = tx
            .query_row(
                &format!("{SELECT} WHERE id = ? AND chat_id = ?"),
                params![preview.id, preview.chat_id],
                row_to_preview,
            )
            .optional()?;
        if let Some(existing) = existing {
            return Ok(PublishOutcome::Existing(existing));
        }
        let used: i64 = tx.query_row(
            "SELECT COALESCE(SUM(bytes), 0) FROM html_previews WHERE chat_id = ?",
            params![preview.chat_id],
            |row| row.get(0),
        )?;
        let used = usize::try_from(used).unwrap_or(usize::MAX);
        if used.saturating_add(preview.bytes) > chat_budget {
            return Ok(PublishOutcome::OverBudget { used });
        }
        tx.execute(
            "INSERT INTO html_previews (id, chat_id, title, html, bytes, created_at) \
             VALUES (?, ?, ?, ?, ?, ?)",
            params![
                preview.id,
                preview.chat_id,
                preview.title,
                preview.html,
                i64::try_from(preview.bytes).unwrap_or(i64::MAX),
                preview.created_at,
            ],
        )?;
        tx.commit()?;
        Ok(PublishOutcome::Stored(preview.clone()))
    }

    /// The preview, only when `chat_id` published it.
    pub fn get(&self, chat_id: &str, id: &str) -> Result<Option<HtmlPreview>, DbError> {
        Ok(self
            .db
            .query_row(
                &format!("{SELECT} WHERE id = ? AND chat_id = ?"),
                params![id, chat_id],
                row_to_preview,
            )
            .optional()?)
    }
}
