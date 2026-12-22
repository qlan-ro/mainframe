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

    /// Record every spawned cloudflared in `registry`, so a crashed daemon's
    /// next startup sweep can reap it.
    #[must_use]
    pub fn with_registry(mut self, registry: Arc<dyn ChildRegistryPort>) -> Self {
        self.registry = registry;
        self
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
