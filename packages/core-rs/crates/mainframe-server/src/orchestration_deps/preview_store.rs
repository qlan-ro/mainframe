//! `PreviewStore` over the DB actor's `html_previews` repository.

use mainframe_db::html_previews::PublishOutcome;
use mainframe_orchestration::errors::PortError;
use mainframe_orchestration::ports::{BoxFuture, PreviewPublish, PreviewStore};
use mainframe_types::html_preview::HtmlPreview;

use crate::db::Db;

pub struct DbPreviewStore {
    db: Db,
}

impl DbPreviewStore {
    pub fn new(db: Db) -> Self {
        Self { db }
    }
}

impl PreviewStore for DbPreviewStore {
    fn publish(
        &self,
        preview: HtmlPreview,
        chat_budget: usize,
    ) -> BoxFuture<'_, Result<PreviewPublish, PortError>> {
        Box::pin(async move {
            let outcome = self
                .db
                .call(move |d| d.html_previews.publish(&preview, chat_budget))
                .await
                .map_err(|err| PortError::Internal(format!("html_previews: {err}")))?;
            Ok(match outcome {
                PublishOutcome::Stored(preview) => PreviewPublish::Stored(preview),
                PublishOutcome::Existing(preview) => PreviewPublish::Existing(preview),
                PublishOutcome::CallTaken => PreviewPublish::CallTaken,
                PublishOutcome::OverBudget { used } => PreviewPublish::OverBudget { used },
            })
        })
    }
}
