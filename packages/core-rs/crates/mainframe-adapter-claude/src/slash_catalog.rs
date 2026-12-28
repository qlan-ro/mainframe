//! The commands a `system/init` event lists (`slash_commands`): the names a
//! prompt can run headless, `userInvocable` commands and skills alike, with
//! terminal-only commands already left out. The event carries names only. Their
//! descriptions and argument hints come from the project's own command files,
//! then from the list an `initialize` reply carries, which the model probe
//! reads outside any project. Without that list, a file of the person's own or
//! what a built-in is known to do describes the name.

use std::path::Path;
use std::sync::{Arc, Mutex};

use mainframe_types::command::ProviderCommand;
use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use crate::frontmatter::parse_frontmatter;
use crate::skills::{argument_hint, home_dir, read_dir_names};
use crate::slash_builtins::builtin_command;

/// The commands the last probe's `initialize` reply listed, shared by every session.
pub(crate) type ReportedCommands = Arc<Mutex<Vec<ProviderCommand>>>;

/// What is known of commands besides their names.
#[derive(Default)]
pub(crate) struct CommandDetails {
    pub(crate) reported: ReportedCommands,
    project: Mutex<Vec<ProviderCommand>>,
    personal: Mutex<Vec<ProviderCommand>>,
}

impl CommandDetails {
    /// Reads the `.claude/commands/*.md` of the project, then of the person, for
    /// the session about to start.
    pub(crate) async fn read_files(&self, project_path: &str) {
        let project = command_files(Path::new(project_path)).await;
        let personal = command_files(&home_dir()).await;
        *self.project.lock_recover() = project;
        *self.personal.lock_recover() = personal;
    }

    fn describe(&self, name: &str) -> ProviderCommand {
        let find = |known: &Mutex<Vec<ProviderCommand>>| {
            let known = known.lock_recover();
            known.iter().find(|command| command.name == name).cloned()
        };
        let described = |command: &ProviderCommand| !command.description.is_empty();
        find(&self.project)
            .or_else(|| find(&self.reported).filter(described))
            .or_else(|| find(&self.personal))
            .or_else(|| builtin_command(name))
            .or_else(|| find(&self.reported))
            .unwrap_or_else(|| ProviderCommand {
                name: name.to_owned(),
                description: String::new(),
                hint: None,
            })
    }
}

/// `None` when the event carries no list, so an older CLI reports no catalog.
pub(crate) fn slash_commands(
    event: &Value,
    details: &CommandDetails,
) -> Option<Vec<ProviderCommand>> {
    let names = event.get("slash_commands")?.as_array()?.iter();
    let names = names.filter_map(Value::as_str);
    Some(names.map(|name| details.describe(name)).collect())
}

/// The `commands` of an `initialize` reply's payload.
pub(crate) fn reported_commands(payload: Option<&Value>) -> Vec<ProviderCommand> {
    let listed = payload.and_then(|payload| payload.get("commands"));
    let listed = listed.and_then(Value::as_array).into_iter().flatten();
    let text = |command: &Value, key: &str| Some(command.get(key)?.as_str()?.trim().to_owned());
    listed
        .filter_map(|command| {
            Some(ProviderCommand {
                name: text(command, "name")?,
                description: text(command, "description").unwrap_or_default(),
                hint: text(command, "argumentHint").filter(|hint| !hint.is_empty()),
            })
        })
        .collect()
}

async fn command_files(root: &Path) -> Vec<ProviderCommand> {
    let dir = root.join(".claude/commands");
    let mut commands = Vec::new();
    for entry in read_dir_names(&dir).await.unwrap_or_default() {
        let Some(name) = entry.strip_suffix(".md") else {
            continue;
        };
        let Ok(raw) = tokio::fs::read_to_string(dir.join(&entry)).await else {
            continue;
        };
        let attributes = parse_frontmatter(&raw).attributes;
        commands.push(ProviderCommand {
            name: name.to_owned(),
            description: attributes.get("description").cloned().unwrap_or_default(),
            hint: argument_hint(&attributes),
        });
    }
    commands
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_init_event_lists_the_commands_a_prompt_can_run() {
        let names = |event: Value| {
            slash_commands(&event, &CommandDetails::default()).map(|commands| {
                commands
                    .into_iter()
                    .map(|command| command.name)
                    .collect::<Vec<_>>()
            })
        };
        let listed =
            json!({ "subtype": "init", "slash_commands": ["compact", "review", 7, "tools:audit"] });
        assert_eq!(
            names(listed),
            Some(vec![
                "compact".into(),
                "review".into(),
                "tools:audit".into()
            ])
        );
        assert_eq!(names(json!({ "slash_commands": [] })), Some(Vec::new()));
        assert_eq!(names(json!({ "subtype": "init" })), None);
    }

    /// A name without a hint anywhere gets none: nothing is made up.
    #[tokio::test]
    async fn a_listed_command_takes_its_hint_from_the_project_file_then_the_cli() {
        let project = tempfile::tempdir().unwrap();
        let dir = project.path().join(".claude/commands");
        std::fs::create_dir_all(&dir).unwrap();
        let deploy = "---\ndescription: Ship it\nargument-hint: \"[environment]\"\n---\nDeploy";
        std::fs::write(dir.join("deploy.md"), deploy).unwrap();
        let reply = json!({ "commands": [
            { "name": "compact", "description": "Compact it", "argumentHint": "<instructions>" },
            { "name": "cost", "description": "Show cost", "argumentHint": "" },
            { "name": "deploy", "description": "Another", "argumentHint": "elsewhere" },
        ] });
        let details = CommandDetails::default();
        *details.reported.lock_recover() = reported_commands(Some(&reply));
        details.read_files(project.path().to_str().unwrap()).await;

        let event = json!({ "slash_commands": ["compact", "cost", "deploy", "unknown"] });
        let commands = slash_commands(&event, &details).unwrap();
        let listed: Vec<_> = commands
            .iter()
            .map(|c| (c.name.as_str(), c.description.as_str(), c.hint.as_deref()))
            .collect();
        assert_eq!(
            listed,
            [
                ("compact", "Compact it", Some("<instructions>")),
                ("cost", "Show cost", None),
                ("deploy", "Ship it", Some("[environment]")),
                ("unknown", "", None),
            ]
        );
    }

    /// The CLI's list can arrive late, or not at all; its own commands still say what they do.
    #[tokio::test]
    async fn a_claude_command_known_only_by_name_still_says_what_it_does() {
        let project = tempfile::tempdir().unwrap();
        let own = home_dir().join(".claude/commands");
        std::fs::create_dir_all(&own).unwrap();
        std::fs::write(own.join("review.md"), "Check my spelling").unwrap();
        let details = CommandDetails::default();
        let reply = json!({ "commands": [{ "name": "context", "description": "" }] });
        *details.reported.lock_recover() = reported_commands(Some(&reply));
        details.read_files(project.path().to_str().unwrap()).await;

        let event = json!({ "slash_commands": ["compact", "context", "review", "ship"] });
        let commands = slash_commands(&event, &details).unwrap();
        let listed: Vec<_> = commands
            .iter()
            .map(|c| (c.name.as_str(), c.description.as_str(), c.hint.as_deref()))
            .collect();
        assert_eq!(
            listed,
            [
                (
                    "compact",
                    "Free up context by summarizing the conversation so far",
                    Some("optional custom summarization instructions")
                ),
                ("context", "Show current context usage", None),
                ("review", "", None),
                ("ship", "", None),
            ]
        );
    }
}
