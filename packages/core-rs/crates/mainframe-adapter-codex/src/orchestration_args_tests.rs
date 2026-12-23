use mainframe_types::orchestration::SecretToken;

use super::*;

fn argv(cmd: &tokio::process::Command) -> Vec<String> {
    cmd.as_std()
        .get_args()
        .map(|a| a.to_string_lossy().into_owned())
        .collect()
}

#[test]
fn launch_adds_three_config_overrides_and_the_env_token() {
    let mut cmd = tokio::process::Command::new("codex");
    cmd.arg("app-server");
    apply_orchestration(&mut cmd, None);
    assert_eq!(argv(&cmd), ["app-server"]);
    let launch = OrchestrationMcpLaunch {
        url: "http://127.0.0.1:31415/mcp".into(),
        token: SecretToken::new("raw-token".into()),
        system_prompt: String::new(),
        only_these_tools: false,
    };
    apply_orchestration(&mut cmd, Some(&launch));
    assert_eq!(
        argv(&cmd),
        [
            "app-server",
            "-c",
            "mcp_servers.mainframe.url=\"http://127.0.0.1:31415/mcp\"",
            "-c",
            "mcp_servers.mainframe.bearer_token_env_var=\"MAINFRAME_MCP_TOKEN\"",
            "-c",
            "mcp_servers.mainframe.tool_timeout_sec=3900",
        ]
    );
    assert!(!argv(&cmd).join(" ").contains("raw-token"));
    let token = cmd
        .as_std()
        .get_envs()
        .find(|(k, _)| *k == MCP_TOKEN_ENV)
        .and_then(|(_, v)| v)
        .map(|v| v.to_string_lossy().into_owned());
    assert_eq!(token.as_deref(), Some("raw-token"));
}

#[test]
fn a_session_for_one_purpose_gets_no_shell_and_no_agents_of_its_own() {
    let mut cmd = tokio::process::Command::new("codex");
    let launch = OrchestrationMcpLaunch {
        url: String::new(),
        token: SecretToken::new("raw-token".into()),
        system_prompt: String::new(),
        only_these_tools: true,
    };
    apply_orchestration(&mut cmd, Some(&launch));
    for off in ["features.shell_tool=false", "features.multi_agent=false"] {
        assert!(argv(&cmd).iter().any(|arg| arg == off), "{off}");
    }
}
