//! Integration test modules for this crate.
#![recursion_limit = "256"]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and fixtures"
)]

#[path = "support/background.rs"]
mod background_support;
#[path = "turn_parity/claude_runs.rs"]
mod claude_runs;
#[path = "turn_parity/claude_scenarios.rs"]
mod claude_scenarios;
#[cfg(unix)]
#[path = "turn_parity/codex_history.rs"]
mod codex_history;
#[path = "support/gates.rs"]
mod gate_support;
#[path = "../src/test_support/git_fixture.rs"]
mod git_fixture;
#[path = "support/long_turn.rs"]
mod long_turn_support;
#[expect(
    dead_code,
    reason = "This target uses a subset of the fixture's helpers"
)]
#[path = "support/model_session.rs"]
mod model_session;
#[path = "turn_parity/support.rs"]
mod parity_support;
#[path = "support/presentation.rs"]
mod presentation_support;
mod support;
mod temporary_chat_lifecycle_support;
#[path = "image_wire/transcript.rs"]
mod transcript;

#[path = "acp_ws_background.rs"]
mod acp_ws_background;
#[path = "acp_ws_background_cancel.rs"]
mod acp_ws_background_cancel;
#[path = "acp_ws_background_gates.rs"]
mod acp_ws_background_gates;
#[path = "acp_ws_background_stop.rs"]
mod acp_ws_background_stop;
#[path = "acp_ws_binary_history.rs"]
mod acp_ws_binary_history;
#[path = "acp_ws_compaction.rs"]
mod acp_ws_compaction;
#[path = "acp_ws_gate_forms.rs"]
mod acp_ws_gate_forms;
#[path = "acp_ws_gate_lanes.rs"]
mod acp_ws_gate_lanes;
#[path = "acp_ws_gates.rs"]
mod acp_ws_gates;
#[path = "acp_ws_integration.rs"]
mod acp_ws_integration;
#[path = "acp_ws_negotiation_gate.rs"]
mod acp_ws_negotiation_gate;
#[path = "acp_ws_provider_switch.rs"]
mod acp_ws_provider_switch;
#[path = "acp_ws_resource_links.rs"]
mod acp_ws_resource_links;
#[path = "acp_ws_session_commands.rs"]
mod acp_ws_session_commands;
#[path = "acp_ws_session_config.rs"]
mod acp_ws_session_config;
#[path = "acp_ws_session_config_defaults.rs"]
mod acp_ws_session_config_defaults;
#[path = "acp_ws_session_config_effort.rs"]
mod acp_ws_session_config_effort;
#[path = "acp_ws_session_config_refusal.rs"]
mod acp_ws_session_config_refusal;
#[path = "acp_ws_session_delete.rs"]
mod acp_ws_session_delete;
#[path = "acp_ws_session_detach.rs"]
mod acp_ws_session_detach;
#[path = "acp_ws_session_folders.rs"]
mod acp_ws_session_folders;
#[path = "acp_ws_session_inputs.rs"]
mod acp_ws_session_inputs;
#[path = "acp_ws_session_lifecycle.rs"]
mod acp_ws_session_lifecycle;
#[path = "acp_ws_session_setup.rs"]
mod acp_ws_session_setup;
#[path = "acp_ws_session_title.rs"]
mod acp_ws_session_title;
#[path = "acp_ws_slow_prompt.rs"]
mod acp_ws_slow_prompt;
#[path = "acp_ws_subagents.rs"]
mod acp_ws_subagents;
#[path = "acp_ws_tool_timing.rs"]
mod acp_ws_tool_timing;
#[path = "adapter_effective_model.rs"]
mod adapter_effective_model;
#[path = "bootstrap_panics.rs"]
mod bootstrap_panics;
#[path = "bootstrap_routes.rs"]
mod bootstrap_routes;
#[path = "chat_background_activity.rs"]
mod chat_background_activity;
#[path = "chat_default_model_catalog.rs"]
mod chat_default_model_catalog;
#[path = "chat_fork.rs"]
mod chat_fork;
#[path = "chat_list_enrich.rs"]
mod chat_list_enrich;
#[path = "chat_storage_failures.rs"]
mod chat_storage_failures;
mod claude_cost;
#[path = "claude_history_prompt_boundaries.rs"]
mod claude_history_prompt_boundaries;
#[path = "claude_presentation_streaming.rs"]
mod claude_presentation_streaming;
#[path = "codex_agent_message_streaming.rs"]
mod codex_agent_message_streaming;
#[path = "codex_presentation_streaming.rs"]
mod codex_presentation_streaming;
#[path = "deleted_worktree_launch.rs"]
mod deleted_worktree_launch;
#[path = "display_projection_scaling.rs"]
mod display_projection_scaling;
#[path = "edit_contents_sharing.rs"]
mod edit_contents_sharing;
#[path = "gateway_key.rs"]
mod gateway_key;
#[path = "handoff_marker_roundtrip.rs"]
mod handoff_marker_roundtrip;
#[path = "hidden_tool_paragraph_boundary.rs"]
mod hidden_tool_paragraph_boundary;
#[path = "http_body_limit.rs"]
mod http_body_limit;
#[path = "http_compression.rs"]
mod http_compression;
#[path = "http_integration.rs"]
mod http_integration;
#[path = "image_payload_sharing.rs"]
mod image_payload_sharing;
#[path = "image_wire_golden.rs"]
mod image_wire_golden;
#[path = "launch_detected.rs"]
mod launch_detected;
#[path = "launch_port_in_use.rs"]
mod launch_port_in_use;
#[path = "live_vs_cold_reload_golden.rs"]
mod live_vs_cold_reload_golden;
#[path = "long_turn_streaming.rs"]
mod long_turn_streaming;
#[path = "presentation_hidden_boundary.rs"]
mod presentation_hidden_boundary;
#[path = "removed_project_launch.rs"]
mod removed_project_launch;
mod routes_artifact_drafts;
mod routes_artifact_previews;
#[path = "routes_attachments.rs"]
mod routes_attachments;
#[path = "routes_auth.rs"]
mod routes_auth;
#[path = "routes_automations_auth.rs"]
mod routes_automations_auth;
#[path = "routes_background_tasks_output.rs"]
mod routes_background_tasks_output;
#[path = "routes_chat_workflow_runs.rs"]
mod routes_chat_workflow_runs;
#[path = "routes_commands.rs"]
mod routes_commands;
#[path = "routes_device.rs"]
mod routes_device;
#[path = "routes_files.rs"]
mod routes_files;
#[path = "routes_files_external.rs"]
mod routes_files_external;
#[path = "routes_folder_scope.rs"]
mod routes_folder_scope;
#[path = "routes_git.rs"]
mod routes_git;
#[path = "routes_git_chat.rs"]
mod routes_git_chat;
#[path = "routes_git_checkout.rs"]
mod routes_git_checkout;
#[path = "routes_git_commit.rs"]
mod routes_git_commit;
#[path = "routes_git_diff.rs"]
mod routes_git_diff;
#[path = "routes_git_diff_submodule.rs"]
mod routes_git_diff_submodule;
#[path = "routes_git_folders.rs"]
mod routes_git_folders;
#[path = "routes_git_remotes.rs"]
mod routes_git_remotes;
mod routes_git_undo_commit;
#[path = "routes_git_write.rs"]
mod routes_git_write;
#[path = "routes_own_files.rs"]
mod routes_own_files;
#[path = "routes_projects.rs"]
mod routes_projects;
#[path = "routes_projects_linked.rs"]
mod routes_projects_linked;
#[path = "routes_projects_named.rs"]
mod routes_projects_named;
#[path = "routes_request_source.rs"]
mod routes_request_source;
#[path = "routes_search.rs"]
mod routes_search;
#[path = "routes_settings.rs"]
mod routes_settings;
#[path = "routes_settings_golden_general.rs"]
mod routes_settings_golden_general;
#[path = "routes_settings_golden_providers.rs"]
mod routes_settings_golden_providers;
#[path = "routes_settings_idle.rs"]
mod routes_settings_idle;
#[path = "routes_setup_advisor.rs"]
mod routes_setup_advisor;
#[path = "routes_skills_cli.rs"]
mod routes_skills_cli;
#[path = "routes_skills_registry.rs"]
mod routes_skills_registry;
#[path = "routes_suggestions.rs"]
mod routes_suggestions;
#[path = "routes_tags.rs"]
mod routes_tags;
mod routes_tags_loaded;
#[path = "routes_tunnel_port_consumers.rs"]
mod routes_tunnel_port_consumers;
#[path = "routes_tunnel_port_dns.rs"]
mod routes_tunnel_port_dns;
#[path = "routes_tunnel_port_scheme.rs"]
mod routes_tunnel_port_scheme;
#[path = "routes_tunnel_ports.rs"]
mod routes_tunnel_ports;
#[path = "routes_voice.rs"]
mod routes_voice;
#[path = "routes_voice_ending.rs"]
mod routes_voice_ending;
#[path = "routes_voice_key.rs"]
mod routes_voice_key;
#[path = "routes_voice_pairing.rs"]
mod routes_voice_pairing;
#[path = "routes_voice_recordings.rs"]
mod routes_voice_recordings;
mod routes_workspace_html;
#[path = "scope_routes.rs"]
mod scope_routes;
#[path = "side_chat_lifecycle.rs"]
mod side_chat_lifecycle;
#[path = "skills_cli_catalog.rs"]
mod skills_cli_catalog;
#[path = "skills_cli_unit.rs"]
mod skills_cli_unit;
#[path = "strict_auth.rs"]
mod strict_auth;
#[path = "temporary_chat_lifecycle.rs"]
mod temporary_chat_lifecycle;
#[path = "transcript_presence_wiring.rs"]
mod transcript_presence_wiring;
#[path = "turn_parity_claude.rs"]
mod turn_parity_claude;
#[path = "turn_parity_claude_child_task.rs"]
mod turn_parity_claude_child_task;
#[path = "turn_parity_claude_stream.rs"]
mod turn_parity_claude_stream;
#[path = "turn_parity_claude_wake.rs"]
mod turn_parity_claude_wake;
#[path = "turn_parity_codex.rs"]
mod turn_parity_codex;
#[path = "turn_parity_codex_rounds.rs"]
mod turn_parity_codex_rounds;
#[path = "unsent_session_launch.rs"]
mod unsent_session_launch;
#[path = "workflow_agent_files_route.rs"]
mod workflow_agent_files_route;
#[path = "workflow_runs_history.rs"]
mod workflow_runs_history;
#[path = "worktree_delete_order.rs"]
mod worktree_delete_order;
#[path = "worktree_setup.rs"]
mod worktree_setup;
#[path = "worktree_teardown_shared_port_tunnel.rs"]
mod worktree_teardown_shared_port_tunnel;
#[path = "ws_integration.rs"]
mod ws_integration;
#[path = "ws_request_source.rs"]
mod ws_request_source;
