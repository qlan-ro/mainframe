//! Checks `session/new` and `session/resume` share. Mainframe advertises no
//! MCP transport and no `systemPrompt`, so ACP requires refusing any value of
//! either rather than ignoring it.

use mainframe_types::acp::jsonrpc::JsonRpcErrorObject;
use serde_json::Value;

use crate::rpc::invalid_params;

pub fn check_setup(
    cwd: &str,
    mcp_servers: Option<&[Value]>,
    system_prompt: Option<&Value>,
) -> Result<(), JsonRpcErrorObject> {
    if !std::path::Path::new(cwd).is_absolute() {
        return Err(invalid_params("cwd must be an absolute path"));
    }
    if mcp_servers.is_some_and(|servers| !servers.is_empty()) {
        return Err(invalid_params("mcpServers: no MCP transport is supported"));
    }
    if system_prompt.is_some_and(|prompt| !prompt.is_null()) {
        return Err(invalid_params("systemPrompt is not supported"));
    }
    Ok(())
}

/// Whether two absolute paths name the same directory, ignoring trailing
/// separators.
pub fn same_path(left: &str, right: &str) -> bool {
    trim_separators(left) == trim_separators(right)
}

fn trim_separators(path: &str) -> &str {
    let trimmed = path.trim_end_matches(['/', '\\']);
    if trimmed.is_empty() { path } else { trimmed }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn setup_requires_an_absolute_cwd_and_refuses_unadvertised_features() {
        let server = [json!({"type": "stdio", "name": "x", "command": "/bin/x"})];
        let cases = [
            ("/work", None, None, true),
            ("/work", Some(&[][..]), Some(Value::Null), true),
            ("work", None, None, false),
            ("", None, None, false),
            ("/work", Some(&server[..]), None, false),
            (
                "/work",
                None,
                Some(json!({"mode": "append", "content": []})),
                false,
            ),
        ];
        for (cwd, servers, prompt, ok) in cases {
            assert_eq!(
                check_setup(cwd, servers, prompt.as_ref()).is_ok(),
                ok,
                "{cwd}"
            );
        }
    }

    #[test]
    fn paths_match_regardless_of_trailing_separators() {
        assert!(same_path("/work/app/", "/work/app"));
        assert!(same_path("/", "/"));
        assert!(!same_path("/work/app", "/work/app2"));
    }
}
