//! Integration test modules for this crate.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and fixtures"
)]

mod common;
#[cfg(unix)]
mod fork_support;
#[cfg(unix)]
mod model_support;

#[path = "agent_message_delta.rs"]
mod agent_message_delta;
#[path = "agent_message_presentation.rs"]
mod agent_message_presentation;
#[path = "approval_handler.rs"]
mod approval_handler;
#[path = "collab_activity.rs"]
mod collab_activity;
#[path = "collab_brief.rs"]
mod collab_brief;
#[path = "collab_completion.rs"]
mod collab_completion;
#[path = "collab_delegation.rs"]
mod collab_delegation;
#[path = "collab_reload.rs"]
mod collab_reload;
#[path = "command_duration.rs"]
mod command_duration;
#[path = "command_metadata.rs"]
mod command_metadata;
#[path = "command_metadata_legacy.rs"]
mod command_metadata_legacy;
#[path = "command_metadata_lifecycle.rs"]
mod command_metadata_lifecycle;
#[path = "configured_model.rs"]
mod configured_model;
#[path = "context_files.rs"]
mod context_files;
#[path = "context_usage.rs"]
mod context_usage;
#[path = "declined_item.rs"]
mod declined_item;
#[path = "error_notification.rs"]
mod error_notification;
#[path = "event_mapper.rs"]
mod event_mapper;
#[path = "fork.rs"]
mod fork;
#[path = "fork_from_message.rs"]
mod fork_from_message;
#[path = "history.rs"]
mod history;
#[path = "history_computer.rs"]
mod history_computer;
#[path = "history_html_render.rs"]
mod history_html_render;
#[path = "history_paging.rs"]
mod history_paging;
#[path = "history_user_images.rs"]
mod history_user_images;
#[path = "image_generation.rs"]
mod image_generation;
#[path = "item_types.rs"]
mod item_types;
#[path = "late_plan_delta.rs"]
mod late_plan_delta;
#[path = "list_models.rs"]
mod list_models;
#[path = "live_vs_history_id_parity.rs"]
mod live_vs_history_id_parity;
#[path = "load_scan_records.rs"]
mod load_scan_records;
#[path = "model_probe_cleanup.rs"]
mod model_probe_cleanup;
#[path = "only_these_tools.rs"]
mod only_these_tools;
#[path = "only_these_tools_real.rs"]
mod only_these_tools_real;
#[path = "orchestration_prompt.rs"]
mod orchestration_prompt;
#[path = "question_history.rs"]
mod question_history;
#[path = "quota_notification.rs"]
mod quota_notification;
#[path = "resume_respawn.rs"]
mod resume_respawn;
#[path = "rollout_reader.rs"]
mod rollout_reader;
#[path = "rollout_reader_archived.rs"]
mod rollout_reader_archived;
#[path = "rollout_unified_exec.rs"]
mod rollout_unified_exec;
#[path = "send_message_input.rs"]
mod send_message_input;
#[path = "skill_input.rs"]
mod skill_input;
#[path = "spawn_handshake.rs"]
mod spawn_handshake;
#[path = "tool_results.rs"]
mod tool_results;
#[path = "turn_error.rs"]
mod turn_error;
#[path = "turn_plan.rs"]
mod turn_plan;
#[path = "turn_start_model.rs"]
mod turn_start_model;
#[path = "turn_steer_echo.rs"]
mod turn_steer_echo;
