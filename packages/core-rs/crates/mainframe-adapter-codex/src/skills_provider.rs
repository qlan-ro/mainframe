use mainframe_adapter_api::{AdapterError, BoxFuture, SkillsProvider};
use mainframe_types::skill::*;

pub struct Provider {
    pub(crate) path: mainframe_runtime::ResolvedPath,
    pub(crate) cli: crate::configured_cli::ConfiguredCli,
}
impl SkillsProvider for Provider {
    fn list_error(&self) -> &str {
        "Failed to list Codex skills"
    }
    fn structured_invocation(&self) -> bool {
        true
    }
    fn list_skills(&self, project: String) -> BoxFuture<'_, Result<Vec<Skill>, AdapterError>> {
        Box::pin(async move {
            let executable = self.cli.executable().await;
            crate::skills::list_skills(&executable, &project, self.path.as_str()).await
        })
    }
}
