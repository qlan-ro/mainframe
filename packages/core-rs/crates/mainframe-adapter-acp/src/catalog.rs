use super::*;
use mainframe_runtime::process::{cli_command, run_captured_limited};
use std::time::Duration;

pub struct CatalogCommand {
    pub args: &'static [&'static str],
    pub parse: fn(&str) -> Vec<AdapterModel>,
}

impl AcpAdapter {
    pub(crate) async fn discover(&self, path: Option<String>) -> Result<Option<Vec<AdapterModel>>> {
        let exe = {
            let mut active = self.executable.lock_recover();
            if let Some(path) = path {
                *active = path;
            }
            active.clone()
        };
        let Some(discovery) = &self.provider.catalog else {
            return Ok(None);
        };
        let mut command = cli_command(&exe, &self.path);
        command.args(discovery.args);
        let output = run_captured_limited(command, Some(Duration::from_secs(12)), 1024 * 1024)
            .await
            .map_err(|_| AdapterError::Unavailable("Could not read the agent's model list."))?;
        if !output.status.success() {
            return Ok(None);
        }
        let models = (discovery.parse)(&String::from_utf8_lossy(&output.stdout));
        if models.is_empty() {
            return Ok(None);
        }
        *self.models.lock_recover() = models.clone();
        Ok(Some(models))
    }
}
