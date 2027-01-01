use super::*;
use crate::{config::Config, connection::Connection, grok::background::Background};
use mainframe_adapter_api::{ContextFiles, ImageInput, SessionSink, adapter::InputQuiescence};
use mainframe_runtime::process::Signal;
use mainframe_types::{
    adapter::{AdapterProcess, AdapterProcessStatus, ControlResponse, SessionSpawnOptions},
    chat::{ChatMessage, ResolvedTuning},
    context::SkillFileEntry,
    model_choice::SessionEffort,
};
use serde_json::json;
use tokio::sync::Mutex as AsyncMutex;

struct Live {
    connection: Connection,
    id: String,
    images: bool,
    config: AsyncMutex<Config>,
    info: Mutex<AdapterProcess>,
    effort: Mutex<SessionEffort>,
}

pub struct Session {
    id: String,
    target: SessionOptions,
    provider: Arc<Provider>,
    path: ResolvedPath,
    executable: Arc<Mutex<Option<String>>>,
    models: Arc<Mutex<Vec<AdapterModel>>>,
    live: Mutex<Option<Arc<Live>>>,
}

impl Session {
    pub fn new(adapter: &AcpAdapter, target: SessionOptions) -> Self {
        Self {
            id: nanoid::nanoid!(),
            target,
            provider: adapter.provider.clone(),
            path: adapter.path.clone(),
            executable: adapter.executable.clone(),
            models: adapter.models.clone(),
            live: Mutex::default(),
        }
    }
    fn active(&self) -> Result<Arc<Live>> {
        self.live
            .lock_recover()
            .clone()
            .filter(|l| !l.connection.process.exit().exited())
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))
    }
    pub fn stop(&self) {
        if let Ok(l) = self.active() {
            l.connection.process.signal(Signal::Kill)
        }
    }
    async fn start(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> Result<AdapterProcess> {
        let exe = match options.as_ref().and_then(|s| s.executable_path.clone()) {
            Some(path) => path,
            None => executable(&self.executable, self.adapter_id(), &self.path).await,
        };
        let connection =
            Connection::start(&exe, &self.path, &self.provider, &self.target, sink.clone())?;
        let mut config = connection
            .wire
            .open(&self.provider, &self.target, options.as_ref(), false)
            .await?;
        let models = self.models.lock_recover().clone();
        config
            .configure(&connection.wire, &self.provider, &models, options.as_ref())
            .await?;
        let info = AdapterProcess {
            id: self.id.clone(),
            adapter_id: self.adapter_id().into(),
            chat_id: self.target.mainframe_chat_id.clone(),
            pid: connection.pid,
            status: AdapterProcessStatus::Ready,
            project_path: self.project_path().into(),
            model: config.model.clone(),
        };
        let id = config.session.clone();
        let live = Arc::new(Live {
            connection,
            id: id.clone(),
            images: config.images,
            effort: Mutex::new(config.effort()),
            config: AsyncMutex::new(config),
            info: Mutex::new(info.clone()),
        });
        *self.live.lock_recover() = Some(live.clone());
        live.connection.wire.stream.lock_recover().live = true;
        if !self.is_spawned() {
            return Err(AdapterError::Unavailable(
                "ACP agent exited during startup.",
            ));
        }
        if let Some(s) = sink {
            s.on_init(&id)
        }
        live.connection.wire.release_parked();
        Ok(info)
    }

    async fn history(&self) -> Result<Vec<ChatMessage>> {
        let mut target = self.target.clone();
        if let Some(live) = self.live.lock_recover().as_ref() {
            target.chat_id = Some(live.id.clone())
        }
        if target.chat_id.is_none() {
            return Ok(vec![]);
        }
        let exe = executable(&self.executable, self.adapter_id(), &self.path).await;
        let connection = Connection::start(&exe, &self.path, &self.provider, &target, None)?;
        connection
            .wire
            .open(&self.provider, &target, None, true)
            .await?;
        connection.shutdown().await?;
        Ok(std::mem::take(
            &mut connection.wire.stream.lock_recover().history,
        ))
    }
    async fn mode(&self, mode: Option<ExecutionMode>, plan: Option<bool>) -> Result<()> {
        let l = self.active()?;
        let mut cfg = l.config.lock().await;
        let mode = mode.unwrap_or(cfg.mode);
        let plan = plan.unwrap_or_else(|| cfg.plans(&l.connection.wire));
        cfg.set_mode(&l.connection.wire, &self.provider, mode, plan)
            .await
    }
}

impl AdapterSession for Session {
    fn id(&self) -> &str {
        &self.id
    }
    fn adapter_id(&self) -> &str {
        self.provider.id
    }
    fn project_path(&self) -> &str {
        &self.target.project_path
    }
    fn is_spawned(&self) -> bool {
        self.active().is_ok()
    }
    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> Reply<'_, AdapterProcess> {
        Box::pin(self.start(options, sink))
    }
    fn get_process_info(&self) -> Option<AdapterProcess> {
        Some(self.active().ok()?.info.lock_recover().clone())
    }
    fn kill(&self) -> Reply<'_, ()> {
        Box::pin(async {
            if let Ok(l) = self.active() {
                l.connection.shutdown().await?
            }
            Ok(())
        })
    }
    fn input_quiescence(&self) -> InputQuiescence {
        self.active().map_or(InputQuiescence::Quiet, |l| {
            l.connection.wire.quiescence(Background::input)
        })
    }
    fn work_quiescence(&self) -> InputQuiescence {
        self.active().map_or(InputQuiescence::Quiet, |l| {
            l.connection.wire.quiescence(Background::work)
        })
    }
    fn send_message(
        &self,
        message: String,
        images: Vec<ImageInput>,
        _uuid: Option<String>,
    ) -> Reply<'_, ()> {
        Box::pin(async move {
            let l = self.active()?;
            crate::commands::allowed(&message, l.connection.wire.dialect.withheld)?;
            if !images.is_empty() && !l.images {
                return Err(AdapterError::Unsupported("send images with this ACP agent"));
            }
            let mut prompt = vec![json!({"type":"text","text":message})];
            prompt.extend(
                images
                    .into_iter()
                    .map(|i| json!({"type":"image","mimeType":i.media_type,"data":i.data})),
            );
            l.connection.wire.prompt(&l.id, prompt)
        })
    }
    fn reads_slash_commands(&self) -> bool {
        true
    }
    fn respond_to_permission(&self, response: ControlResponse) -> Reply<'_, ()> {
        Box::pin(async move {
            let l = self.active()?;
            let wire = &l.connection.wire;
            if wire.gates.approves_plan(&response) {
                let mode = response.execution_mode.unwrap_or(ExecutionMode::Default);
                let mut cfg = l.config.lock().await;
                return cfg.approve_plan(wire, &self.provider, mode, response);
            }
            wire.answer(response)
        })
    }
    fn interrupt(&self) -> Reply<'_, ()> {
        Box::pin(async {
            let l = self.active()?;
            if let Some(turn) = l.connection.wire.cancel(&l.id)? {
                let weak = Arc::downgrade(&l);
                tokio::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(10)).await;
                    if let Some(l) = weak.upgrade() {
                        l.connection
                            .wire
                            .stop_if_stuck(&turn, &l.connection.process);
                    }
                });
            }
            Ok(())
        })
    }
    fn set_model(&self, model: String) -> Reply<'_, ()> {
        Box::pin(async move {
            let l = self.active()?;
            let mut cfg = l.config.lock().await;
            let models = self.models.lock_recover().clone();
            cfg.set_model(&l.connection.wire, &models, &model).await?;
            l.info.lock_recover().model = cfg.model.clone();
            *l.effort.lock_recover() = cfg.effort();
            Ok(())
        })
    }
    fn effort(&self) -> SessionEffort {
        self.active()
            .map(|l| l.effort.lock_recover().clone())
            .unwrap_or_default()
    }
    fn apply_tuning(&self, tuning: ResolvedTuning) -> Reply<'_, ()> {
        Box::pin(async move {
            if let Some(effort) = tuning.effort {
                let l = self.active()?;
                let mut cfg = l.config.lock().await;
                cfg.set_effort(&l.connection.wire, effort).await?;
                *l.effort.lock_recover() = cfg.effort();
            }
            Ok(())
        })
    }
    fn effective_model(&self) -> BoxFuture<'_, Option<String>> {
        Box::pin(async { self.get_process_info()?.model })
    }
    fn set_permission_mode(&self, mode: ExecutionMode) -> Reply<'_, ()> {
        Box::pin(self.mode(Some(mode), None))
    }
    fn set_plan_mode(&self, on: bool) -> Reply<'_, ()> {
        Box::pin(self.mode(None, Some(on)))
    }
    fn history_sources(&self) -> BoxFuture<'_, Vec<std::path::PathBuf>> {
        Box::pin(async move {
            if self.provider.id != "agy" || self.target.fork_source.is_some() {
                return Vec::new();
            }
            let id = self
                .live
                .lock_recover()
                .as_ref()
                .map(|live| live.id.clone())
                .or_else(|| self.target.chat_id.clone());
            match (std::env::home_dir(), id) {
                (Some(home), Some(id)) => google::history::sources(&home, &id).await,
                _ => Vec::new(),
            }
        })
    }
    fn load_history(&self) -> Reply<'_, Vec<ChatMessage>> {
        Box::pin(self.history())
    }
    fn get_context_files(&self) -> ContextFiles {
        ContextFiles::default()
    }
    fn extract_plan_files(&self) -> Reply<'_, Vec<String>> {
        Box::pin(async { Ok(vec![]) })
    }
    fn extract_skill_files(&self) -> Reply<'_, Vec<SkillFileEntry>> {
        Box::pin(async { Ok(vec![]) })
    }
    fn cancel_queued_message(&self, _uuid: String) -> Reply<'_, bool> {
        Box::pin(async { Ok(false) })
    }
}
