use mainframe_runtime::ResolvedPath;
use std::sync::{Arc, Mutex};

use crate::identity::{InspectProcess, Inspection, InspectionError, ProcessIdentity};
use mainframe_types::sync::LockExt;

pub struct ProcessDeps {
    pub(crate) lsof: Mutex<crate::lsof::Seam>,
    pub(crate) inspect: Mutex<InspectProcess>,
    pub(crate) kill: Mutex<crate::kill::KillSeam>,
}

impl ProcessDeps {
    pub fn new(path: ResolvedPath) -> Self {
        let inspect_path = path.clone();
        Self {
            inspect: Mutex::new(Arc::new(move |pid| {
                Box::pin(crate::identity::inspect(pid, inspect_path.clone()))
            })),
            lsof: crate::lsof::new_seam(path.clone()),
            kill: crate::kill::new_seam(path),
        }
    }
    pub(crate) async fn matches(
        &self,
        identity: &ProcessIdentity,
    ) -> Result<bool, InspectionError> {
        self.inspect(identity.pid)
            .await
            .map(|info| info.is_some_and(|info| info.identity == *identity))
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
