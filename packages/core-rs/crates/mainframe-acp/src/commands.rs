//! A session's effective slash commands and what runs each one: the
//! daemon's built-ins, then the commands its runtime reports, then the skills
//! it loads. A name is listed once, by the first source that has it, and a
//! prompt naming it runs that same entry. Names a prompt could never invoke
//! (empty, or holding whitespace or a `/`) are left out.
//!
//! Once the runtime has reported its catalog, that catalog says which skills
//! a prompt can run: a scanned skill it lacks is not listed, and one it has
//! keeps the scan's label at the runtime's position.

use std::collections::HashSet;

use mainframe_types::acp::commands::{
    AvailableCommand, CommandOrigin, CommandSource, TextCommandInput,
};
use mainframe_types::command::{CustomCommand, ProviderCommand};
use mainframe_types::skill::{Skill, SkillInvocation, SkillScope};

const SKILL_HINT: &str = "arguments (optional)";

/// Everything a session's list is built from.
pub struct CommandSources<'a> {
    pub adapter_id: &'a str,
    pub builtins: &'a [CustomCommand],
    /// The runtime's own catalog; `None` until it has reported one.
    pub provider: Option<&'a [ProviderCommand]>,
    pub skills: &'a [Skill],
    /// The runtime runs a skill from a selection naming its file, not from
    /// `/name` in the prompt's text.
    pub structured_skills: bool,
}

/// What runs a listed command.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CommandTarget {
    /// The daemon expands it before the agent sees the prompt.
    Builtin,
    /// The runtime reads `/name` in the prompt's text.
    Text,
    /// The runtime runs the skill the prompt selects.
    Skill(SkillInvocation),
}

/// One listed command and what runs it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogEntry {
    pub command: AvailableCommand,
    pub target: CommandTarget,
}

pub fn effective_catalog(sources: &CommandSources<'_>) -> Vec<CatalogEntry> {
    let skills = sorted_skills(sources.skills);
    let builtins = sources.builtins.iter().map(builtin_entry);
    let provider = sources.provider.unwrap_or_default().iter().map(|command| {
        match skills
            .iter()
            .find(|skill| invocation(skill) == command.name)
        {
            Some(skill) => skill_entry(skill, sources.structured_skills),
            None => provider_entry(sources.adapter_id, command),
        }
    });
    let loose = skills
        .iter()
        .filter(|_| sources.provider.is_none())
        .map(|skill| skill_entry(skill, sources.structured_skills));
    let mut seen = HashSet::new();
    builtins
        .chain(provider)
        .chain(loose)
        .filter(|entry| {
            let name = &entry.command.name;
            invocable(name) && seen.insert(name.clone())
        })
        .collect()
}

pub fn effective_commands(sources: &CommandSources<'_>) -> Vec<AvailableCommand> {
    effective_catalog(sources)
        .into_iter()
        .map(|entry| entry.command)
        .collect()
}

/// The entry a prompt naming `name` runs, if the list has it.
pub fn resolve<'a>(catalog: &'a [CatalogEntry], name: &str) -> Option<&'a CatalogEntry> {
    catalog.iter().find(|entry| entry.command.name == name)
}

fn invocable(name: &str) -> bool {
    !name.is_empty() && !name.contains(|c: char| c.is_whitespace() || c == '/')
}

/// A built-in's prompt is the daemon's template; text after its name adds to it.
fn builtin_entry(command: &CustomCommand) -> CatalogEntry {
    CatalogEntry {
        command: AvailableCommand {
            name: command.name.clone(),
            description: command.description.clone(),
            input: command.argument_hint.clone().map(text_input),
            meta: CommandOrigin {
                argument_hint: command.argument_hint.clone(),
                ..origin(CommandSource::Mainframe)
            }
            .to_meta(),
        },
        target: CommandTarget::Builtin,
    }
}

fn provider_entry(adapter_id: &str, command: &ProviderCommand) -> CatalogEntry {
    CatalogEntry {
        command: AvailableCommand {
            name: command.name.clone(),
            description: command.description.clone(),
            input: command.hint.clone().map(text_input),
            meta: CommandOrigin {
                adapter_id: Some(adapter_id.to_owned()),
                argument_hint: command.hint.clone(),
                ..origin(CommandSource::Provider)
            }
            .to_meta(),
        },
        target: CommandTarget::Text,
    }
}

/// Skills in a stable order whatever order the scan found them in: by
/// invocation name, a project skill before a user one before a plugin's.
fn sorted_skills(skills: &[Skill]) -> Vec<&Skill> {
    let mut sorted: Vec<&Skill> = skills.iter().collect();
    sorted.sort_by(|a, b| {
        (invocation(a), scope_rank(a.scope), &a.id).cmp(&(
            invocation(b),
            scope_rank(b.scope),
            &b.id,
        ))
    });
    sorted
}

fn skill_entry(skill: &Skill, structured: bool) -> CatalogEntry {
    let target = if structured {
        CommandTarget::Skill(SkillInvocation {
            name: skill.name.clone(),
            path: skill.file_path.clone(),
        })
    } else {
        CommandTarget::Text
    };
    CatalogEntry {
        command: AvailableCommand {
            name: invocation(skill).to_owned(),
            description: skill.description.clone(),
            input: Some(text_input(
                (skill.argument_hint.clone()).unwrap_or_else(|| SKILL_HINT.to_owned()),
            )),
            meta: CommandOrigin {
                adapter_id: Some(skill.adapter_id.clone()),
                display_name: Some(skill.display_name.clone()),
                argument_hint: skill.argument_hint.clone(),
                scope: Some(skill.scope),
                ..origin(CommandSource::Skill)
            }
            .to_meta(),
        },
        target,
    }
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

fn text_input(hint: String) -> TextCommandInput {
    TextCommandInput { hint }
}

fn origin(source: CommandSource) -> CommandOrigin {
    CommandOrigin {
        source,
        adapter_id: None,
        display_name: None,
        argument_hint: None,
        scope: None,
    }
}

#[cfg(test)]
#[path = "commands_tests.rs"]
mod tests;
