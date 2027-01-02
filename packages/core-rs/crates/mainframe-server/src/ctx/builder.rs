use super::*;

pub struct AppCtxBuilder {
    #[cfg(any(test, feature = "test-support"))]
    pub(super) test_defaults: bool,
    db: Db,
    data_dir: PathBuf,
    own_files: OwnFiles,
    git: Option<GitFactory>,
    services: Option<Services>,
    broadcast: Option<broadcast::Sender<DaemonEvent>>,
    ws_clients: Option<WsClients>,
    facade_hub: Option<Arc<FacadeHub>>,
    facade_heartbeat_interval_ms: Option<u64>,
    adapter_registry: Option<Arc<AdapterRegistry>>,
    background_tasks: Option<Arc<BackgroundTaskTracker>>,
    claude_workflows: Option<Arc<ClaudeWorkflowStore>>,
    chat_manager: Option<Arc<ChatManager>>,
    launch_registry: Option<Arc<LaunchRegistry>>,
    tunnel_manager: Option<Arc<TunnelManager>>,
    port_tunnels: Option<Arc<PortTunnelRegistry>>,
    lsp_manager: Option<Arc<LspManager>>,
    plugin_manager: Option<Arc<PluginManager>>,
    automations: Option<Option<Arc<AutomationsEngine>>>,
    credentials: Option<Arc<crate::credentials::CredentialService>>,
    orchestration: Option<Arc<OrchestrationService>>,
    quota: Option<Arc<dyn QuotaService>>,
    voice: Option<Arc<crate::voice::VoiceService>>,
    version: Option<String>,
    port: Option<u16>,
    auth_secret: Option<Option<String>>,
    strict_auth: bool,
    page_origins: PageOrigins,
    gateway_key: Option<GatewayKey>,
    personal_worker: Option<bool>,
    resolved_path: Option<ResolvedPath>,
    tunnel_url: Option<Arc<RwLock<Option<String>>>>,
}

impl AppCtxBuilder {
    pub(super) fn new(db: Db, data_dir: PathBuf) -> Self {
        Self {
            #[cfg(any(test, feature = "test-support"))]
            test_defaults: false,
            db,
            own_files: OwnFiles::new([data_dir.clone()]),
            data_dir,
            git: None,
            services: None,
            broadcast: None,
            ws_clients: None,
            facade_hub: None,
            facade_heartbeat_interval_ms: None,
            adapter_registry: None,
            background_tasks: None,
            claude_workflows: None,
            chat_manager: None,
            launch_registry: None,
            tunnel_manager: None,
            port_tunnels: None,
            lsp_manager: None,
            plugin_manager: None,
            automations: None,
            credentials: None,
            orchestration: None,
            quota: None,
            voice: None,
            version: None,
            port: None,
            auth_secret: None,
            strict_auth: false,
            page_origins: PageOrigins::default(),
            gateway_key: None,
            personal_worker: None,
            resolved_path: None,
            tunnel_url: None,
        }
    }
    /// Where `config.json` is, when that is not the data directory.
    pub fn config_dir(mut self, value: PathBuf) -> Self {
        self.own_files = OwnFiles::new([self.data_dir.clone(), value]);
        self
    }
    pub fn git(mut self, value: GitFactory) -> Self {
        self.git = Some(value);
        self
    }
    pub fn services(mut self, value: Services) -> Self {
        self.services = Some(value);
        self
    }
    pub fn broadcast(mut self, value: broadcast::Sender<DaemonEvent>) -> Self {
        self.broadcast = Some(value);
        self
    }
    pub fn ws_clients(mut self, value: WsClients) -> Self {
        self.ws_clients = Some(value);
        self
    }
    pub fn facade_hub(mut self, value: Arc<FacadeHub>) -> Self {
        self.facade_hub = Some(value);
        self
    }
    pub fn facade_heartbeat_interval_ms(mut self, value: u64) -> Self {
        self.facade_heartbeat_interval_ms = Some(value);
        self
    }
    pub fn adapter_registry(mut self, value: Arc<AdapterRegistry>) -> Self {
        self.adapter_registry = Some(value);
        self
    }
    pub fn background_tasks(mut self, value: Arc<BackgroundTaskTracker>) -> Self {
        self.background_tasks = Some(value);
        self
    }
    pub fn claude_workflows(mut self, value: Arc<ClaudeWorkflowStore>) -> Self {
        self.claude_workflows = Some(value);
        self
    }
    pub fn chat_manager(mut self, value: Arc<ChatManager>) -> Self {
        self.chat_manager = Some(value);
        self
    }
    pub fn launch_registry(mut self, value: Arc<LaunchRegistry>) -> Self {
        self.launch_registry = Some(value);
        self
    }
    pub fn tunnel_manager(mut self, value: Arc<TunnelManager>) -> Self {
        self.tunnel_manager = Some(value);
        self
    }
    pub fn port_tunnels(mut self, value: Arc<PortTunnelRegistry>) -> Self {
        self.port_tunnels = Some(value);
        self
    }
    pub fn lsp_manager(mut self, value: Arc<LspManager>) -> Self {
        self.lsp_manager = Some(value);
        self
    }
    pub fn plugin_manager(mut self, value: Arc<PluginManager>) -> Self {
        self.plugin_manager = Some(value);
        self
    }
    pub fn automations(mut self, value: Option<Arc<AutomationsEngine>>) -> Self {
        self.automations = Some(value);
        self
    }
    pub fn credentials(mut self, value: Arc<crate::credentials::CredentialService>) -> Self {
        self.credentials = Some(value);
        self
    }
    pub fn orchestration(mut self, value: Arc<OrchestrationService>) -> Self {
        self.orchestration = Some(value);
        self
    }
    pub fn quota(mut self, value: Arc<dyn QuotaService>) -> Self {
        self.quota = Some(value);
        self
    }
    pub fn voice(mut self, value: Arc<crate::voice::VoiceService>) -> Self {
        self.voice = Some(value);
        self
    }
    pub fn version(mut self, value: String) -> Self {
        self.version = Some(value);
        self
    }
    pub fn port(mut self, value: u16) -> Self {
        self.port = Some(value);
        self
    }
    pub fn auth_secret(mut self, value: Option<String>) -> Self {
        self.auth_secret = Some(value);
        self
    }
    pub fn strict_auth(mut self, value: bool) -> Self {
        self.strict_auth = value;
        self
    }
    pub fn page_origins(mut self, value: PageOrigins) -> Self {
        self.page_origins = value;
        self
    }
    pub fn gateway_key(mut self, value: Option<GatewayKey>) -> Self {
        self.gateway_key = value;
        self
    }
    pub fn personal_worker(mut self, value: bool) -> Self {
        self.personal_worker = Some(value);
        self
    }
    pub fn resolved_path(mut self, value: ResolvedPath) -> Self {
        self.resolved_path = Some(value);
        self
    }
    pub fn tunnel_url(mut self, value: Arc<RwLock<Option<String>>>) -> Self {
        self.tunnel_url = Some(value);
        self
    }
    pub fn build(self) -> Result<AppCtx, BuildError> {
        #[cfg(any(test, feature = "test-support"))]
        if self.test_defaults {
            return Ok(self.assemble_test());
        }
        self.assemble()
    }
}

mod assemble;

pub use assemble::BuildError;
#[cfg(any(test, feature = "test-support"))]
mod test_defaults;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn production_builder_rejects_missing_dependencies() {
        let db =
            Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")))
                .unwrap();
        let result = AppCtx::builder(db, PathBuf::from("/unused")).build();
        assert!(
            matches!(result, Err(error) if error.to_string() == "missing application context dependency: services")
        );
    }
}
