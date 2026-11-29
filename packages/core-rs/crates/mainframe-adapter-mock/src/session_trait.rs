use crate::recorded_method::RecordedMethod;
use mainframe_types::sync::LockExt as _;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use mainframe_adapter_api::{
    AdapterError, AdapterSession, BoxFuture, ContextFiles, ImageInput, SessionSink,
    StopBackgroundTaskResult,
};
use mainframe_types::adapter::{AdapterProcess, ControlResponse, SessionSpawnOptions};
use mainframe_types::chat::{ChatMessage, ResolvedTuning};
use mainframe_types::context::SkillFileEntry;
use mainframe_types::settings::ExecutionMode;

use crate::fixture::messages_from_events;
use crate::history::remap_history_paths;
use crate::session::ReplaySession;

impl AdapterSession for ReplaySession {
    fn id(&self) -> &str {
        &self.id
    }

    fn adapter_id(&self) -> &str {
        "mock-cli"
    }

    fn project_path(&self) -> &str {
        &self.project_path
    }

    fn is_spawned(&self) -> bool {
        self.spawned.load(Ordering::SeqCst)
    }

    /// Recordings ack a queued prompt with `on_queued_processed` once the running
    /// turn ends, so the chat manager may enrol mock sends in `queuedRefs`.
    fn supports_replay_ack(&self) -> bool {
        true
    }

    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        Box::pin(async move {
            self.ensure_loaded().await?;
            self.spawned.store(true, Ordering::SeqCst);
            *self.sink.lock_recover() = sink;
            // `mcp_call` steps reach the daemon with this spawn's credential.
            *self.orchestration.lock_recover() = options.and_then(|o| o.orchestration_mcp);
            let (batch, base) = {
                let mut state = self.state.lock_recover();
                let base = state.last_delay;
                let batch = state.replay.drain_outputs();
                if let Some(last) = batch.last() {
                    state.last_delay = last.delay_ms;
                }
                (batch, base)
            };
            self.emit(batch, base).await;
            Ok(self.process_info())
        })
    }

    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async move {
            self.spawned.store(false, Ordering::SeqCst);
            self.forget_queue();
            // A killed CLI reports its exit, and that report is what runs the
            // daemon's sweep: queued refs dropped, process state back to idle.
            // Claude gets it from the dying child's waiter; a replay session has
            // no process, so it says so itself — otherwise a chat restarted by
            // the clear-context path still looks busy and strands every ref.
            if let Some(sink) = self.sink() {
                sink.on_exit(None);
            }
            Ok(())
        })
    }

    fn get_process_info(&self) -> Option<AdapterProcess> {
        self.is_spawned().then(|| self.process_info())
    }

    fn send_message(
        &self,
        _message: String,
        _images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async move {
            if let Some(uuid) = uuid {
                if self.queue_prompt(uuid.clone()) {
                    return Ok(());
                }
                // The daemon filed a queuedRef for this prompt before it knew the
                // replay would start at once; nothing later would retire it.
                if let Some(sink) = self.sink() {
                    sink.on_queued_processed(&uuid);
                }
            }
            self.advance(RecordedMethod::SendMessage).await;
            Ok(())
        })
    }

    fn supports_steer(&self) -> bool {
        self.state
            .lock_recover()
            .replay
            .peek_input(&RecordedMethod::Steer)
    }

    fn steer(
        &self,
        _message: String,
        _images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async move {
            if !self.supports_steer() {
                return Err(AdapterError::Unsupported("steer".into()));
            }
            self.advance(RecordedMethod::Steer).await;
            if let (Some(sink), Some(uuid)) = (self.sink(), uuid) {
                sink.on_queued_processed(&uuid);
            }
            Ok(())
        })
    }

    fn respond_to_permission(
        &self,
        _response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async move {
            self.advance(RecordedMethod::RespondToPermission).await;
            Ok(())
        })
    }

    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async move {
            self.advance(RecordedMethod::Interrupt).await;
            Ok(())
        })
    }

    fn set_model(&self, _model: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }

    fn set_permission_mode(&self, _mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }

    fn set_plan_mode(&self, _on: bool) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }

    fn send_command(
        &self,
        _command: String,
        _args: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }

    fn cancel_queued_message(&self, uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>> {
        Box::pin(async move { Ok(self.drop_queued_prompt(&uuid)) })
    }

    fn get_context_files(&self) -> ContextFiles {
        ContextFiles::default()
    }

    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        Box::pin(async move {
            self.ensure_loaded().await?;
            let state = self.state.lock_recover();
            let mut history = messages_from_events(&state.replay.events, &self.id);
            if let Some(cut) = self.fork_cut.as_deref()
                && let Some(end) = history.iter().position(|m| m.id == cut)
            {
                history.truncate(end);
            }
            remap_history_paths(&mut history, &self.project_path);
            Ok(history)
        })
    }

    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    fn stop_background_task(
        &self,
        _task_id: String,
    ) -> BoxFuture<'_, Result<StopBackgroundTaskResult, AdapterError>> {
        Box::pin(async {
            Ok(StopBackgroundTaskResult {
                ok: false,
                error: Some("unsupported".to_string()),
            })
        })
    }

    fn apply_tuning(&self, _tuning: ResolvedTuning) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }
}
