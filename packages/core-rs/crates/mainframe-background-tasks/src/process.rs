use crate::identity::{InspectProcess, Inspection, InspectionError, ProcessIdentity};
use mainframe_types::sync::LockExt;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use mainframe_runtime::ResolvedPath;

/// The OS probes and signals a tracker uses, each swappable in tests.
pub(crate) struct ProcessDeps {
    pub(crate) lsof: Mutex<crate::lsof::LsofFn>,
    /// Set after the first "lsof not installed" warning, so liveness ticks
    /// don't repeat it every minute.
    pub(crate) lsof_missing_warned: AtomicBool,
    pub(crate) inspect: Mutex<InspectProcess>,
    pub(crate) kill: Mutex<crate::kill::KillSeam>,
}

impl ProcessDeps {
    pub(crate) fn new(path: ResolvedPath) -> Self {
        let inspect_path = path.clone();
        Self {
            inspect: Mutex::new(Arc::new(move |pid| {
                Box::pin(crate::identity::inspect(pid, inspect_path.clone()))
            })),
            lsof: Mutex::new(crate::lsof::real_lsof(path.clone())),
            lsof_missing_warned: AtomicBool::new(false),
            kill: crate::kill::new_seam(path),
        }
    }
    pub(crate) async fn matches(
        &self,
        identity: &ProcessIdentity,
    ) -> Result<bool, InspectionError> {
        match self.inspect(identity.pid).await? {
            Some(info) => identity.verify(&info.identity),
            None => Ok(false),
        }
    }

    pub(crate) async fn inspect(&self, pid: u32) -> Inspection {
        let inspect = self.inspect.lock_recover().clone();
        inspect(pid).await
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
