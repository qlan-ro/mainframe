use crate::ctx::AppCtx;
use mainframe_acp::resume::ResumePort;
use mainframe_acp::revision_log::RevisionLog;
use mainframe_acp::{ResumeOptions, ResumeReplay, dispatch_resume_with};
use mainframe_chat::chat_manager::HistoryRetry;
use mainframe_types::acp::extensions::RevisionCursor;
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, JsonRpcResponse};
use std::sync::Mutex;

pub(super) struct PreparedResume {
    pub cache_request: JsonRpcRequest,
    pub cache_validation: Option<mainframe_chat::HistoryValidation>,
    pub from_cache: bool,
    /// Answered from the adapter's newest pages: once the history loads in
    /// full, the window's turn stamps are re-sent where they changed.
    from_pages: bool,
    segment_retry: bool,
    /// Set when this reply leaves no tail behind: it came from the adapter's
    /// pages, or it read the history itself before any validation existed
    /// (`persist_resume` then stores nothing). The first-window request and
    /// its options are stored once the history is complete (`complete_history`).
    pub tail_request: Option<(JsonRpcRequest, ResumeOptions)>,
    pub response: JsonRpcResponse,
    pub replay: ResumeReplay,
}

pub(super) async fn prepare_resume(
    request: JsonRpcRequest,
    session_id: Option<&str>,
    ctx: &AppCtx,
    ports: &dyn ResumePort,
    revision_log: Option<(&Mutex<RevisionLog>, RevisionCursor)>,
    options: ResumeOptions,
) -> PreparedResume {
    let cache_validation = session_id.and_then(|id| ctx.chat.chat_manager.history_validation(id));
    if let Some(retry) = history_retry(&request) {
        return prepare_retry(
            request,
            retry,
            cache_validation.is_none(),
            ports,
            revision_log,
            options,
        )
        .await;
    }
    let cache_request = request.clone();
    let (cached, from_pages) = cached_resume(
        ctx,
        &request,
        options,
        revision_log.as_ref().map(|(_, cursor)| cursor),
    )
    .await;
    let from_cache = cached.is_some();
    // A tail is a windowed first reply; nothing else is ever stored as one.
    let untailed =
        options.windowed_history && (from_pages || (!from_cache && cache_validation.is_none()));
    let (response, replay) = match cached {
        Some(cached) => cached,
        None => dispatch_resume_with(request, ports, revision_log, options).await,
    };

    let tail_request = untailed.then(|| (cache_request.clone(), options));
    PreparedResume {
        cache_request,
        cache_validation,
        from_cache,
        from_pages,
        segment_retry: false,
        tail_request,
        response,
        replay,
    }
}

async fn cached_resume(
    ctx: &AppCtx,
    request: &JsonRpcRequest,
    options: ResumeOptions,
    cursor: Option<&RevisionCursor>,
) -> (Option<(JsonRpcResponse, ResumeReplay)>, bool) {
    let manager = &ctx.chat.chat_manager;
    let hub = &ctx.chat.facade_hub;
    if let Some(tail) = hub
        .persisted_resume(manager, request, options, cursor)
        .await
    {
        return (Some(tail), false);
    }
    let pages = hub
        .adapter_window_resume(manager, request, options, cursor)
        .await;
    let from_pages = pages.is_some();
    (pages, from_pages)
}

fn history_retry(request: &JsonRpcRequest) -> Option<HistoryRetry> {
    request
        .params
        .as_ref()
        .and_then(|params| params.pointer("/_meta/_mainframe.dev/historyRetry"))
        .and_then(|value| serde_json::from_value(value.clone()).ok())
}

async fn prepare_retry(
    request: JsonRpcRequest,
    retry: HistoryRetry,
    needs_validation: bool,
    ports: &dyn ResumePort,
    revision_log: Option<(&Mutex<RevisionLog>, RevisionCursor)>,
    options: ResumeOptions,
) -> PreparedResume {
    let cache_request = request.clone();
    let segment_retry = matches!(retry, HistoryRetry::Segment(_));
    let tail_request = (!segment_retry && options.windowed_history && needs_validation)
        .then(|| (cache_request.clone(), options));
    let (response, replay) = retry
        .scope(dispatch_resume_with(request, ports, revision_log, options))
        .await;
    PreparedResume {
        cache_request,
        cache_validation: None,
        from_cache: false,
        from_pages: false,
        segment_retry,
        tail_request,
        response,
        replay,
    }
}

impl PreparedResume {
    pub(super) fn complete_history(
        &mut self,
        ctx: &std::sync::Arc<AppCtx>,
        chat_id: &str,
        windowed: bool,
    ) {
        if self.segment_retry {
            return;
        }
        complete_history(
            ctx.clone(),
            chat_id.to_owned(),
            self.tail_request.take(),
            windowed,
            self.from_pages,
        );
    }
}

/// Loads the chat in full behind a resume reply: after every windowed reply,
/// and after any other reply on a chat nothing has loaded (a warm-up that
/// returned early leaves the lifecycle load to the resume). `tail` (the
/// first-window request and its options) is set when the reply left no tail:
/// the loaded history then becomes the chat's persisted tail. `from_pages`:
/// the reply's turn stamps saw only the adapter's newest pages, so the loaded
/// history re-stamps what the client holds.
fn complete_history(
    ctx: std::sync::Arc<AppCtx>,
    chat_id: String,
    tail: Option<(JsonRpcRequest, ResumeOptions)>,
    windowed: bool,
    from_pages: bool,
) {
    let manager = std::sync::Arc::clone(&ctx.chat.chat_manager);
    let already_loaded = !windowed && manager.is_chat_loaded(&chat_id);
    tokio::spawn(async move {
        if already_loaded {
            manager.resume_idle_codex_on_open(&chat_id).await;
            return;
        }
        manager.load_chat(&chat_id).await;
        manager.publish_initial_history_state(&chat_id);
        if from_pages {
            ctx.chat.facade_hub.restamp_window(&manager, &chat_id).await;
        }
        if let Some((request, options)) = tail {
            ctx.chat
                .facade_hub
                .persist_loaded_tail(manager.clone(), request, options)
                .await;
        }
        manager.resume_idle_codex_on_open(&chat_id).await;
    });
}
