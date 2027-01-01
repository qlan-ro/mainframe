use crate::{AdapterError, Result};
use mainframe_types::command::ProviderCommand;
use serde_json::Value;

/// The commands an ACP v1 `available_commands_update` lists; an entry
/// without a name is skipped.
pub fn provider_commands(update: &Value) -> Vec<ProviderCommand> {
    update["availableCommands"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|command| {
            Some(ProviderCommand {
                name: command["name"].as_str()?.to_owned(),
                description: command["description"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned(),
                hint: command["input"]["hint"].as_str().map(str::to_owned),
            })
        })
        .collect()
}

/// Refuses a message that runs one of the `withheld` commands.
pub fn allowed(message: &str, withheld: &[&str]) -> Result<()> {
    let typed = message.trim_start().strip_prefix('/');
    let command = typed.and_then(|typed| typed.split_whitespace().next());
    if command.is_some_and(|command| withheld.contains(&command)) {
        return Err(AdapterError::DeliveryRejected(
            "Mainframe decides what runs without asking. Pick Unattended under Permissions instead."
                .into(),
        ));
    }
    Ok(())
}
