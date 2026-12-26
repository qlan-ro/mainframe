//! What Claude Code's own commands do, for a session whose CLI gave only their
//! names. A name missing here stays without a description.

use mainframe_types::command::ProviderCommand;

const BUILTINS: &[(&str, &str, Option<&str>)] = &[
    (
        "compact",
        "Free up context by summarizing the conversation so far",
        Some("optional custom summarization instructions"),
    ),
    ("context", "Show current context usage", None),
    (
        "cost",
        "Show the total cost and duration of the current session",
        None,
    ),
    (
        "extra-usage",
        "Configure extra usage to keep working when limits are hit",
        None,
    ),
    (
        "init",
        "Initialize a new CLAUDE.md file with codebase documentation",
        None,
    ),
    (
        "insights",
        "Generate a report analyzing your Claude Code sessions",
        None,
    ),
    ("release-notes", "View release notes", None),
    ("review", "Review a pull request", Some("pr number")),
    (
        "security-review",
        "Complete a security review of the pending changes on the current branch",
        None,
    ),
];

pub(crate) fn builtin_command(name: &str) -> Option<ProviderCommand> {
    let (name, description, hint) = BUILTINS.iter().find(|(known, ..)| *known == name)?;
    Some(ProviderCommand {
        name: (*name).to_owned(),
        description: (*description).to_owned(),
        hint: hint.map(str::to_owned),
    })
}
