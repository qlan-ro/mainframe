//! A writable skill set in memory that records where it was listed.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_adapter_api::{AdapterError, BoxFuture, SkillsProvider};
use mainframe_types::skill::{CreateSkillInput, Skill, SkillScope};

#[derive(Default)]
pub struct SkillShelf {
    skills: Mutex<Vec<Skill>>,
    listed_at: Mutex<Vec<String>>,
    structured: AtomicBool,
    /// Makes every scan fail.
    pub broken: AtomicBool,
    /// Held by a test, keeps every scan from finishing.
    pub scans: tokio::sync::Mutex<()>,
}

impl SkillShelf {
    pub fn put(&self, name: &str) {
        self.skills.lock().unwrap().push(skill(name));
    }

    /// Lets a prompt select a listed skill, the way Codex takes one.
    pub fn select_by_path(&self) {
        self.structured.store(true, Ordering::Relaxed);
    }

    /// Every directory a scan asked for, oldest first.
    pub fn listed_at(&self) -> Vec<String> {
        self.listed_at.lock().unwrap().clone()
    }
}

fn skill(name: &str) -> Skill {
    Skill {
        id: format!("tool-timing-cli:project:{name}"),
        adapter_id: "tool-timing-cli".into(),
        name: name.into(),
        display_name: name.into(),
        description: format!("The {name} skill"),
        scope: SkillScope::Project,
        plugin_name: None,
        file_path: format!("/skills/{name}/SKILL.md"),
        content: String::new(),
        invocation_name: None,
        argument_hint: None,
    }
}

impl SkillsProvider for SkillShelf {
    fn writable(&self) -> bool {
        true
    }

    fn structured_invocation(&self) -> bool {
        self.structured.load(Ordering::Relaxed)
    }

    fn list_skills(&self, project: String) -> BoxFuture<'_, Result<Vec<Skill>, AdapterError>> {
        self.listed_at.lock().unwrap().push(project);
        let skills = self.skills.lock().unwrap().clone();
        Box::pin(async move {
            let _free = self.scans.lock().await;
            if self.broken.load(Ordering::Relaxed) {
                return Err(AdapterError::Message("no skill list".into()));
            }
            Ok(skills)
        })
    }

    fn create_skill(
        &self,
        _project: String,
        input: CreateSkillInput,
    ) -> BoxFuture<'_, Result<Skill, AdapterError>> {
        let created = skill(&input.name);
        self.skills.lock().unwrap().push(created.clone());
        Box::pin(async move { Ok(created) })
    }
}
