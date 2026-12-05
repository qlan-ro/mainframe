use mainframe_adapter_api::{AdapterError, BoxFuture, SkillsProvider};
use mainframe_types::skill::{AgentConfig, Skill};

/// Skills and agents from the project's `.claude` directory, tagged with the
/// registration's adapter id.
pub(crate) struct ProjectSkills {
    adapter_id: String,
}

impl ProjectSkills {
    pub(crate) fn new(adapter_id: &str) -> Self {
        Self {
            adapter_id: adapter_id.to_string(),
        }
    }
}

impl SkillsProvider for ProjectSkills {
    fn supports_agents(&self) -> bool {
        true
    }

    fn list_skills(&self, project: String) -> BoxFuture<'_, Result<Vec<Skill>, AdapterError>> {
        Box::pin(async move { Ok(crate::skills::list_skills(&self.adapter_id, &project).await) })
    }

    fn list_agents(
        &self,
        project: String,
    ) -> BoxFuture<'_, Result<Vec<AgentConfig>, AdapterError>> {
        Box::pin(async move { Ok(crate::skills::list_agents(&self.adapter_id, &project).await) })
    }
}
