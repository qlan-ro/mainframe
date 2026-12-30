//! One-shot texts from the adapter that owns the chat.
use mainframe_adapter_api::Adapter;
use std::sync::Arc;

/// An unregistered adapter and a failed call are logged apart, so an operator can tell them.
pub(super) async fn title(
    adapter: Option<Arc<dyn Adapter>>,
    adapter_id: &str,
    (content, binary): (&str, &str),
) -> Option<String> {
    let Some(adapter) = adapter else {
        tracing::warn!(
            adapter_id,
            reason = "unknown_adapter",
            "title generation skipped"
        );
        return None;
    };
    let title = adapter.generate_title(content.to_owned(), binary.to_owned());
    title.await.unwrap_or_else(|err| {
        tracing::warn!(error = %err, adapter_id, reason = "adapter_error", "title generation failed");
        None
    })
}

pub(super) async fn text(
    adapter: Option<Arc<dyn Adapter>>,
    adapter_id: &str,
    (prompt, binary): (&str, &str),
) -> Option<String> {
    let adapter = adapter?;
    let text = adapter.write_short(prompt.to_owned(), binary.to_owned());
    text.await.unwrap_or_else(|err| {
        tracing::warn!(error = %err, adapter_id, "a short text was not written");
        None
    })
}
