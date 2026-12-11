use std::sync::Arc;

use mainframe_adapter_api::{AdapterSession, BoxFuture};
use mainframe_background_tasks::kill::{SessionLike, StopRefused};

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
