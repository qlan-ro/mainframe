//! A fixed skill list for a stub provider, recording where it was read.

use std::sync::{Arc, Mutex};

use mainframe_adapter_api::{AdapterError, BoxFuture, SkillsProvider};
use mainframe_types::skill::{Skill, SkillScope};

use super::StubAdapter;

#[derive(Default)]
pub(crate) struct StubSkills {
    names: Vec<String>,
    pub(crate) listed_at: Mutex<Vec<String>>,
}

impl SkillsProvider for StubSkills {
    fn list_skills(&self, project: String) -> BoxFuture<'_, Result<Vec<Skill>, AdapterError>> {
        self.listed_at.lock().unwrap().push(project);
        let skills = self.names.iter().map(|name| skill(name)).collect();
        Box::pin(async move { Ok(skills) })
    }
}

fn skill(name: &str) -> Skill {
    Skill {
        id: format!("stub:project:{name}"),
        adapter_id: "stub".into(),
        name: name.rsplit(':').next().unwrap_or(name).into(),
        display_name: name.into(),
        description: format!("The {name} skill"),
        scope: SkillScope::Project,
        plugin_name: None,
        file_path: format!("/private/skills/{name}/SKILL.md"),
        content: "Private skill body".into(),
        invocation_name: Some(name.into()),
        argument_hint: None,
    }
}

impl StubAdapter {
    /// This adapter, listing `names` as its skills.
    pub(crate) fn with_skills(mut self: Arc<Self>, names: &[&str]) -> Arc<Self> {
        let skills = StubSkills {
            names: names.iter().map(|name| (*name).to_owned()).collect(),
            ..StubSkills::default()
        };
        Arc::get_mut(&mut self).expect("unshared adapter").skills = Some(Arc::new(skills));
        self
    }
}
