#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(clippy::unwrap_used, reason = "Test fixtures and assertions")
)]

mod catalog;
mod commands;
mod config;
mod connection;
mod forms;
mod gates;
mod google;
mod grok;
mod permission;
mod plan;
mod session;
mod setup;
mod stream;
mod tool;
mod turn;

pub use catalog::Catalog;
pub use google::google;
pub use grok::grok;
use mainframe_adapter_api::{
    Adapter, AdapterError, AdapterSession, BoxFuture, PlanModeActionHandler,
    version::version_stdout,
};
use mainframe_runtime::ResolvedPath;
use mainframe_types::{
    adapter::{AdapterCapabilities, AdapterModel, ControlResponse, SessionOptions},
    display::ToolCategories,
    settings::ExecutionMode,
    sync::LockExt,
};
pub use permission::Approves;
use serde_json::Value;
use std::sync::{Arc, Mutex, Weak};

type Result<T> = std::result::Result<T, AdapterError>;
type Reply<'a, T> = BoxFuture<'a, Result<T>>;

/// The agent's own mode for a Mainframe mode, and the requests Mainframe answers for it.
pub type ModeSelector = fn(ExecutionMode, bool) -> Result<(&'static str, Approves)>;

/// What an agent adds to ACP's replies and errors.
#[derive(Clone, Copy)]
pub struct Dialect {
    pub login_hint: &'static str,
    /// Adds the person's reason to the reply that refuses a call.
    pub refuse: fn(&mut Value, &ControlResponse),
    /// What an error of the agent's own means.
    pub error: fn(&Value) -> Option<&'static str>,
    /// The agent's commands that would undo the chat's permission mode.
    pub withheld: &'static [&'static str],
}

impl Dialect {
    pub fn plain(login_hint: &'static str) -> Self {
        Self {
            login_hint,
            refuse: |_, _| {},
            error: |_| None,
            withheld: &[],
        }
    }
}

pub struct Provider {
    pub id: &'static str,
    pub name: &'static str,
    pub args: &'static [&'static str],
    pub env: &'static [(&'static str, &'static str)],
    pub catalog: Option<Catalog>,
    pub quota: Option<Arc<dyn mainframe_adapter_api::QuotaSource>>,
    pub mode: Option<ModeSelector>,
    pub capabilities: AdapterCapabilities,
    pub dialect: Dialect,
    /// Refuses an agent whose `initialize` reply shows a version Mainframe can't drive.
    pub supported: fn(&Value) -> Result<()>,
    /// Takes instructions for its system prompt in `_meta.rules`.
    pub rules: bool,
    pub plan_handler: Option<Arc<dyn PlanModeActionHandler>>,
}

pub struct AcpAdapter {
    provider: Arc<Provider>,
    path: ResolvedPath,
    executable: Arc<Mutex<Option<String>>>,
    models: Arc<Mutex<Vec<AdapterModel>>>,
    sessions: Mutex<Vec<Weak<session::Session>>>,
}

impl AcpAdapter {
    pub fn new(provider: Provider, path: ResolvedPath) -> Self {
        Self {
            executable: Arc::default(),
            provider: Arc::new(provider),
            path,
            models: Arc::default(),
            sessions: Mutex::default(),
        }
    }
}

async fn executable(selected: &Mutex<Option<String>>, id: &str, path: &ResolvedPath) -> String {
    let current = selected.lock_recover().clone();
    if let Some(exe) = current {
        return exe;
    }
    mainframe_adapter_api::resolve_executable::default_executable(id, path).await
}

/// The version in a `--version` line, which may name the program around it.
fn version_number(line: &str) -> &str {
    line.split_whitespace()
        .find(|word| word.starts_with(|c: char| c.is_ascii_digit()))
        .unwrap_or(line.trim())
}

impl Adapter for AcpAdapter {
    fn id(&self) -> &str {
        self.provider.id
    }
    fn name(&self) -> &str {
        self.provider.name
    }
    fn capabilities(&self) -> AdapterCapabilities {
        self.provider.capabilities
    }
    fn quota_source(&self) -> Option<Arc<dyn mainframe_adapter_api::QuotaSource>> {
        self.provider.quota.clone()
    }
    fn catalog(&self) -> Vec<AdapterModel> {
        self.models.lock_recover().clone()
    }
    fn refresh_catalog(&self, path: Option<String>) -> Reply<'_, Option<Vec<AdapterModel>>> {
        Box::pin(self.discover(path))
    }
    fn invalidate_catalog(&self) {
        self.models.lock_recover().clear();
        *self.executable.lock_recover() = None;
    }
    fn is_installed(&self) -> Reply<'_, bool> {
        Box::pin(async { Ok(self.get_version().await?.is_some()) })
    }
    fn get_version(&self) -> Reply<'_, Option<String>> {
        Box::pin(async {
            let exe = executable(&self.executable, self.id(), &self.path).await;
            Ok(version_stdout(&exe, &self.path)
                .await
                .map(|s| version_number(&s).to_owned()))
        })
    }
    fn get_tool_categories(&self) -> Option<ToolCategories> {
        self.provider.plan_handler.as_ref()?;
        Some(ToolCategories {
            hidden: [grok::plan::ENTER_TOOL, "TodoWrite"]
                .map(String::from)
                .into(),
            explore: Default::default(),
            progress: Default::default(),
            subagent: Default::default(),
        })
    }
    fn display_decoders(&self) -> Arc<dyn mainframe_display::ToolResultDecoders> {
        Arc::new(mainframe_display::decoders::MainframeDecoders)
    }
    fn create_plan_mode_handler(&self) -> Option<Arc<dyn PlanModeActionHandler>> {
        self.provider.plan_handler.clone()
    }
    fn create_session(&self, options: SessionOptions) -> Arc<dyn AdapterSession> {
        let session = Arc::new(session::Session::new(self, options));
        let mut sessions = self.sessions.lock_recover();
        sessions.retain(|s| s.strong_count() > 0);
        sessions.push(Arc::downgrade(&session));
        session
    }
    fn kill_all(&self) {
        for session in self
            .sessions
            .lock_recover()
            .iter()
            .filter_map(Weak::upgrade)
        {
            session.stop();
        }
    }
    fn live_sessions(&self) -> Vec<Arc<dyn AdapterSession>> {
        let sessions = self.sessions.lock_recover();
        let live = sessions.iter().filter_map(Weak::upgrade);
        live.map(|s| s as Arc<dyn AdapterSession>).collect()
    }
}

#[cfg(test)]
mod tests;
