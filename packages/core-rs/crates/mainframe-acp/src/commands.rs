//! A session's effective slash commands: the daemon's built-ins, then the
//! commands its provider advertises, then the skills its runtime loads. A
//! name is listed once, by the first source that has it, so a prompt naming
//! it always runs the entry the client was shown. Names a prompt could never
//! invoke (empty, or holding whitespace or a `/`) are left out.

use std::collections::HashSet;

use mainframe_types::acp::commands::{
    AvailableCommand, CommandOrigin, CommandSource, TextCommandInput,
};
use mainframe_types::command::{CustomCommand, ProviderCommand};
use mainframe_types::skill::{Skill, SkillScope};

const BUILTIN_HINT: &str = "additional instructions (optional)";
const SKILL_HINT: &str = "arguments (optional)";

/// Everything a session's list is built from.
pub struct CommandSources<'a> {
    pub adapter_id: &'a str,
    pub builtins: &'a [CustomCommand],
    pub provider: &'a [ProviderCommand],
    pub skills: &'a [Skill],
}

pub fn effective_commands(sources: &CommandSources<'_>) -> Vec<AvailableCommand> {
    let builtins = sources.builtins.iter().map(builtin_command);
    let provider = sources
        .provider
        .iter()
        .map(|command| provider_command(sources.adapter_id, command));
    let skills = skill_commands(sources.skills);
    let mut seen = HashSet::new();
    builtins
        .chain(provider)
        .chain(skills)
        .filter(|command| invocable(&command.name) && seen.insert(command.name.clone()))
        .collect()
}

fn invocable(name: &str) -> bool {
    !name.is_empty() && !name.contains(|c: char| c.is_whitespace() || c == '/')
}

/// A built-in's prompt is the daemon's template; text after its name adds to it.
fn builtin_command(command: &CustomCommand) -> AvailableCommand {
    AvailableCommand {
        name: command.name.clone(),
        description: command.description.clone(),
        input: Some(TextCommandInput {
            hint: BUILTIN_HINT.into(),
        }),
        meta: origin(CommandSource::Mainframe, None, None, None),
    }
}

fn provider_command(adapter_id: &str, command: &ProviderCommand) -> AvailableCommand {
    AvailableCommand {
        name: command.name.clone(),
        description: command.description.clone(),
        input: command.hint.clone().map(|hint| TextCommandInput { hint }),
        meta: origin(CommandSource::Provider, Some(adapter_id), None, None),
    }
}

/// Skills in a stable order whatever order the scan found them in: by
/// invocation name, a project skill before a user one before a plugin's.
fn skill_commands(skills: &[Skill]) -> impl Iterator<Item = AvailableCommand> {
    let mut sorted: Vec<&Skill> = skills.iter().collect();
    sorted.sort_by(|a, b| {
        (invocation(a), scope_rank(a.scope), &a.id).cmp(&(
            invocation(b),
            scope_rank(b.scope),
            &b.id,
        ))
    });
    sorted.into_iter().map(|skill| AvailableCommand {
        name: invocation(skill).to_owned(),
        description: skill.description.clone(),
        input: Some(TextCommandInput {
            hint: SKILL_HINT.into(),
        }),
        meta: origin(
            CommandSource::Skill,
            Some(&skill.adapter_id),
            Some(&skill.display_name),
            Some(skill.scope),
        ),
    })
}

fn invocation(skill: &Skill) -> &str {
    skill.invocation_name.as_deref().unwrap_or(&skill.name)
}

fn scope_rank(scope: SkillScope) -> u8 {
    match scope {
        SkillScope::Project => 0,
        SkillScope::Global => 1,
        SkillScope::Plugin => 2,
    }
}

fn origin(
    source: CommandSource,
    adapter_id: Option<&str>,
    display_name: Option<&str>,
    scope: Option<SkillScope>,
) -> Option<serde_json::Value> {
    CommandOrigin {
        source,
        adapter_id: adapter_id.map(str::to_owned),
        display_name: display_name.map(str::to_owned),
        scope,
    }
    .to_meta()
}

#[cfg(test)]
#[path = "commands_tests.rs"]
mod tests;
