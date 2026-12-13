#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(clippy::unwrap_used, reason = "Test fixtures and assertions")
)]

mod catalog;
mod connection;
mod forms;
mod gates;
mod google;
mod session;
mod setup;
mod stream;

pub use catalog::CatalogCommand;
pub use google::google;
use mainframe_adapter_api::{
    Adapter, AdapterError, AdapterSession, BoxFuture, version::version_stdout,
};
use mainframe_runtime::ResolvedPath;
use mainframe_types::{
    adapter::{AdapterCapabilities, AdapterModel, SessionOptions},
    settings::ExecutionMode,
    sync::LockExt,
};
use std::sync::{Arc, Mutex, Weak};

type Result<T> = std::result::Result<T, AdapterError>;
type Reply<'a, T> = BoxFuture<'a, Result<T>>;

pub type ModeSelector = fn(ExecutionMode, bool) -> Result<&'static str>;

pub struct Provider {
    pub id: &'static str,
    pub name: &'static str,
    pub args: &'static [&'static str],
    pub catalog: Option<CatalogCommand>,
    pub mode: Option<ModeSelector>,
    pub capabilities: AdapterCapabilities,
    pub login_hint: &'static str,
}

pub struct AcpAdapter {
    provider: Arc<Provider>,
    path: ResolvedPath,
    executable: Arc<Mutex<String>>,
    models: Arc<Mutex<Vec<AdapterModel>>>,
    sessions: Mutex<Vec<Weak<session::Session>>>,
}

impl AcpAdapter {
    pub fn new(provider: Provider, path: ResolvedPath) -> Self {
        Self {
            executable: Arc::new(Mutex::new(provider.id.to_owned())),
            provider: Arc::new(provider),
            path,
            models: Arc::default(),
            sessions: Mutex::default(),
        }
    }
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
    fn catalog(&self) -> Vec<AdapterModel> {
        self.models.lock_recover().clone()
    }
    fn refresh_catalog(&self, path: Option<String>) -> Reply<'_, Option<Vec<AdapterModel>>> {
        Box::pin(self.discover(path))
    }
    fn invalidate_catalog(&self) {
        self.models.lock_recover().clear();
    }
    fn is_installed(&self) -> Reply<'_, bool> {
        Box::pin(async { Ok(self.get_version().await?.is_some()) })
    }
    fn get_version(&self) -> Reply<'_, Option<String>> {
        Box::pin(async {
            let exe = self.executable.lock_recover().clone();
            Ok(version_stdout(&exe, &self.path)
                .await
                .map(|s| s.trim().to_owned()))
        })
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
}

#[cfg(test)]
mod tests;
