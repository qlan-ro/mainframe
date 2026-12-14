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
