use super::*;
use mainframe_types::sync::LockExt as _;

impl TunnelManager {
    pub fn new(broadcast: Option<BroadcastFn>) -> Self {
        Self::with_config(broadcast, TunnelConfig::default())
    }

    pub fn with_config(broadcast: Option<BroadcastFn>, config: TunnelConfig) -> Self {
        Self {
            tunnels: Arc::new(DashMap::new()),
            live: Arc::new(StdMutex::new(HashMap::new())),
            next_id: AtomicU64::new(0),
            spawn_gate: tokio::sync::Mutex::new(false),
            verified_at: Arc::new(DashMap::new()),
            broadcast: broadcast.unwrap_or_else(|| Arc::new(|_event| {})),
            config,
            client: mainframe_runtime::http::client(),
            registry: Arc::new(NoopChildRegistry),
            resolved_path: None,
            signal: kill_signal(),
            dns_lookup: system_dns_lookup(),
            origin_check: origin::system_origin_check(),
        }
    }

    /// Replace how a tunnel hostname is resolved (a test seam).
    #[must_use]
    pub fn with_dns_lookup(mut self, lookup: DnsLookupFn) -> Self {
        self.dns_lookup = lookup;
        self
    }

    /// Construct with a child registry + spawn-binary path.
    /// `cloudflared_path` sets the spawned binary (default bare `cloudflared`).
    pub fn with_options(broadcast: Option<BroadcastFn>, options: TunnelManagerOptions) -> Self {
        let mut config = TunnelConfig::default();
        if let Some(path) = options.cloudflared_path {
            config.cloudflared_bin = path;
        }
        let mut manager = Self::with_config(broadcast, config);
        if let Some(registry) = options.registry {
            manager.registry = registry;
        }
        manager
    }

    /// Inject the boot-resolved login-shell `PATH` (see
    /// `mainframe_runtime::ResolvedPath`) applied to the `cloudflared` spawn.
    #[must_use]
    pub fn with_resolved_path(mut self, path: impl Into<String>) -> Self {
        self.resolved_path = Some(mainframe_runtime::ResolvedPath::from_value(path.into()));
        self
    }

    pub(super) fn lock_live(&self) -> MutexGuard<'_, HashMap<u64, TunnelProcess>> {
        self.live.lock_recover()
    }
}
