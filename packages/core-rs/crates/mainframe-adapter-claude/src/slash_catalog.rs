//! The commands a `system/init` event lists (`slash_commands`): the names a
//! prompt can run headless, `userInvocable` commands and skills alike, with
//! terminal-only commands already left out. The CLI sends names only.

use mainframe_types::command::ProviderCommand;
use serde_json::Value;

/// `None` when the event carries no list, so an older CLI reports no catalog.
pub(crate) fn slash_commands(event: &Value) -> Option<Vec<ProviderCommand>> {
    let names = event.get("slash_commands")?.as_array()?;
    let commands = names
        .iter()
        .filter_map(Value::as_str)
        .map(|name| ProviderCommand {
            name: name.to_owned(),
            description: String::new(),
            hint: None,
        });
    Some(commands.collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_init_event_lists_the_commands_a_prompt_can_run() {
        let names = |event: Value| {
            slash_commands(&event).map(|commands| {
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
}
