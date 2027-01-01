use super::*;
use crate::connection::Connection;
use mainframe_runtime::process::{cli_command, run_captured_limited};
use serde_json::Value;
use std::time::Duration;

const LIMIT: Duration = Duration::from_secs(12);

/// Where an agent lists the models of the signed-in account.
pub enum Catalog {
    /// A command's output.
    Command(&'static [&'static str], fn(&str) -> Vec<AdapterModel>),
    /// Its reply to `initialize`.
    Handshake(fn(&Value) -> Vec<AdapterModel>),
}

impl AcpAdapter {
    pub(crate) async fn discover(&self, path: Option<String>) -> Result<Option<Vec<AdapterModel>>> {
        if let Some(path) = path {
            *self.executable.lock_recover() = Some(path);
        }
        let exe = executable(&self.executable, self.id(), &self.path).await;
        let models = match &self.provider.catalog {
            None => return Ok(None),
            Some(Catalog::Command(args, parse)) => {
                self.listed(&exe, args).await?.map(|s| parse(&s))
            }
            Some(Catalog::Handshake(parse)) => Some(parse(&self.handshake(&exe).await?)),
        };
        let Some(models) = models.filter(|m| !m.is_empty()) else {
            return Ok(None);
        };
        *self.models.lock_recover() = models.clone();
        Ok(Some(models))
    }

    async fn listed(&self, exe: &str, args: &[&str]) -> Result<Option<String>> {
        let mut command = cli_command(exe, &self.path);
        command.args(args);
        let output = run_captured_limited(command, Some(LIMIT), 1024 * 1024)
            .await
            .map_err(|_| AdapterError::Unavailable("Could not read the agent's model list."))?;
        Ok(output
            .status
            .success()
            .then(|| String::from_utf8_lossy(&output.stdout).into_owned()))
    }

    async fn handshake(&self, exe: &str) -> Result<Value> {
        let target = SessionOptions {
            project_path: std::env::temp_dir().display().to_string(),
            ..Default::default()
        };
        let agent = Connection::start(exe, &self.path, &self.provider, &target, None)?;
        let reply = tokio::time::timeout(LIMIT, agent.wire.initialize(&self.provider)).await;
        agent.shutdown().await?;
        reply.map_err(|_| AdapterError::Timeout("The agent did not list its models in time"))?
    }
}
