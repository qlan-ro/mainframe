//! `html_previews` (migration 39): previews published with `html_render`.
//! Rows are immutable and each tool call publishes at most one. The id is
//! derived from the chat, the call and the content, so a retried publish finds
//! the row the first attempt wrote, and a read must name the same chat and
//! call.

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
    /// This tool call already published a different preview.
    CallTaken,
    /// Storing it would take the chat past its byte budget.
    OverBudget { used: usize },
}

#[derive(Clone)]
pub struct HtmlPreviewsRepository {
    db: Rc<Connection>,
}

fn row_to_preview(row: &Row<'_>) -> rusqlite::Result<HtmlPreview> {
    let bytes: i64 = row.get(5)?;
    Ok(HtmlPreview {
        id: row.get(0)?,
        chat_id: row.get(1)?,
        tool_call_id: row.get(2)?,
        title: row.get(3)?,
        html: row.get(4)?,
        bytes: usize::try_from(bytes).unwrap_or_default(),
        created_at: row.get(6)?,
    })
}

const SELECT: &str =
    "SELECT id, chat_id, tool_call_id, title, html, bytes, created_at FROM html_previews";

impl HtmlPreviewsRepository {
    #[must_use]
    pub fn new(db: Rc<Connection>) -> Self {
        Self { db }
    }

    /// Stores `preview` unless its call already published, in one
    /// transaction so two publishes cannot both pass the budget check.
    pub fn publish(
        &self,
        preview: &HtmlPreview,
        chat_budget: usize,
    ) -> Result<PublishOutcome, DbError> {
        let tx = self.db.unchecked_transaction()?;
        let existing = tx
            .query_row(
                &format!("{SELECT} WHERE chat_id = ? AND tool_call_id = ?"),
                params![preview.chat_id, preview.tool_call_id],
                row_to_preview,
            )
            .optional()?;
        match existing {
            Some(existing) if existing.id == preview.id => {
                return Ok(PublishOutcome::Existing(existing));
            }
            Some(_) => return Ok(PublishOutcome::CallTaken),
            None => {}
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
            "INSERT INTO html_previews \
             (id, chat_id, tool_call_id, title, html, bytes, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?)",
            params![
                preview.id,
                preview.chat_id,
                preview.tool_call_id,
                preview.title,
                preview.html,
                i64::try_from(preview.bytes).unwrap_or(i64::MAX),
                preview.created_at,
            ],
        )?;
        tx.commit()?;
        Ok(PublishOutcome::Stored(preview.clone()))
    }

    /// The preview, only when the call `tool_call_id` in `chat_id` published it.
    pub fn get(
        &self,
        chat_id: &str,
        tool_call_id: &str,
        id: &str,
    ) -> Result<Option<HtmlPreview>, DbError> {
        Ok(self
            .db
            .query_row(
                &format!("{SELECT} WHERE id = ? AND chat_id = ? AND tool_call_id = ?"),
                params![id, chat_id, tool_call_id],
                row_to_preview,
            )
            .optional()?)
    }
}
