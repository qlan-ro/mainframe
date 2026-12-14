use std::sync::Arc;

use mainframe_adapter_api::{AdapterSession, BoxFuture};
use mainframe_background_tasks::kill::{
    KillArgs, KillError, KillOutcome, SessionLike, StopRefused, kill_background_task,
};

use crate::ctx::AppCtx;

/// Stop one background task of a chat: through its live session when it has
/// one, else by signalling the task's spool writers.
pub(crate) async fn kill_task(
    ctx: &AppCtx,
    chat_id: &str,
    task_id: &str,
) -> Result<KillOutcome, KillError> {
    let session = ctx
        .chat
        .chat_manager
        .get_session_for_chat(chat_id)
        .map(SessionKillBridge);
    kill_background_task(KillArgs {
        chat_id,
        task_id,
        session: session.as_ref().map(|s| s as &dyn SessionLike),
        tracker: &ctx.core.background_tasks,
    })
    .await
}

pub(crate) struct SessionKillBridge(pub(crate) Arc<dyn AdapterSession>);

impl SessionLike for SessionKillBridge {
    fn stop_background_task<'a>(
        &'a self,
        task_id: &'a str,
    ) -> BoxFuture<'a, Result<(), StopRefused>> {
        Box::pin(async move {
            let stop = self.0.stop_background_task(task_id.to_string()).await;
            let stop = stop.map_err(|error| StopRefused(error.to_string()))?;
            if stop.ok {
                return Ok(());
            }
            let reason = stop.error;
            Err(StopRefused(reason.unwrap_or_else(|| {
                "the session refused to stop the task".to_string()
            })))
        })
    }
}
