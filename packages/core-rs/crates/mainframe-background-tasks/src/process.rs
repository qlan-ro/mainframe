use std::sync::Mutex;
use std::sync::atomic::AtomicBool;

use mainframe_runtime::{ResolvedPath, process::inspect};
use mainframe_types::BoxFuture;
use mainframe_types::sync::LockExt;
use std::path::Path;
use std::sync::Arc;

type CwdProbe = Arc<dyn Fn(u32) -> BoxFuture<'static, Option<String>> + Send + Sync>;

/// The OS probes and signals a tracker uses, each swappable in tests.
pub(crate) struct ProcessDeps {
    pub(crate) lsof: Mutex<crate::lsof::LsofFn>,
    /// Set after the first "lsof not installed" warning, so liveness ticks
    /// don't repeat it every minute.
    pub(crate) lsof_missing_warned: AtomicBool,
    pub(crate) cwd: Mutex<CwdProbe>,
    pub(crate) kill: Mutex<crate::kill::KillSeam>,
}

impl ProcessDeps {
    pub(crate) fn new(path: ResolvedPath) -> Self {
        let cwd_path = path.clone();
        Self {
            cwd: Mutex::new(Arc::new(move |pid| {
                let path = cwd_path.clone();
                Box::pin(async move { inspect::cwd(pid, Some(&path)).await })
            })),
            lsof: Mutex::new(crate::lsof::real_lsof(path.clone())),
            lsof_missing_warned: AtomicBool::new(false),
            kill: crate::kill::new_seam(path),
        }
    }
    pub(crate) async fn writer_in_workspace(&self, pid: u32, workspace: &Path) -> bool {
        let probe = self.cwd.lock_recover().clone();
        probe(pid)
            .await
            .is_some_and(|cwd| Path::new(&cwd).starts_with(workspace))
    }
}

impl Default for ProcessDeps {
    fn default() -> Self {
        Self::new(ResolvedPath::from_value(
            std::env::var("PATH").unwrap_or_default(),
        ))
    }
}

impl std::fmt::Debug for ProcessDeps {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ProcessDeps").finish_non_exhaustive()
    }
}
