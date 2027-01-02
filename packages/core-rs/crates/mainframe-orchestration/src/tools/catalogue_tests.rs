use std::collections::HashSet;

use super::*;

#[test]
fn every_name_resolves_to_its_own_tool() {
    for tool in Tool::ALL {
        assert_eq!(Tool::from_name(tool.name()), Some(tool));
    }
    assert_eq!(Tool::from_name("chat_delete"), None);
}

#[test]
fn every_tool_is_listed_once_with_closed_schemas_and_annotations() {
    let mut tools = list(true, None, ComputerTools::Own);
    tools.push(Tool::ResultShow.definition().to_json(Tool::ResultShow));
    tools.push(Tool::ComputerRun.definition().to_json(Tool::ComputerRun));
    tools.push(Tool::ChatArchive.definition().to_json(Tool::ChatArchive));
    let names: HashSet<_> = tools.iter().map(|t| t["name"].as_str()).collect();
    assert_eq!(names.len(), tools.len());
    for tool in &tools {
        assert_eq!(tool["inputSchema"]["type"], "object");
        assert_eq!(tool["inputSchema"]["additionalProperties"], false);
        let leaves = tool["name"] == "credential_request";
        assert_eq!(tool["annotations"]["openWorldHint"], leaves);
        assert!(tool.get("outputSchema").is_none());
        assert!(tool["description"].as_str().is_some_and(|d| !d.is_empty()));
    }
}

#[test]
fn read_tools_are_marked_read_only() {
    for tool in Tool::ALL {
        let read = matches!(
            tool,
            Tool::Capabilities
                | Tool::ChatList
                | Tool::ChatRead
                | Tool::ChatWait
                | Tool::TaskStatus
                | Tool::ArtifactRead
                | Tool::AutomationList
                | Tool::ComputerStatus
                | Tool::ComputerObserve
                | Tool::CredentialList
        );
        assert_eq!(tool.definition().read_only, read, "{}", tool.name());
    }
}
