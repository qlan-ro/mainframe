//! The no-persistence spawn decision and the context-loss transition it feeds
//! into `lifecycle_manager`'s `do_load_chat` and `do_start_chat`.

use mainframe_types::chat::Chat;

/// Per-spawn decision: a chat only ever spawns with no vendor persistence when
/// it is itself temporary AND the adapter reports the capability. Never derived
/// from the adapter id — callers pass in the registry's reported
/// `capabilities.no_persistence`.
fn should_start_without_persistence(
    temporary: bool,
    adapter_supports_no_persistence: bool,
) -> bool {
    temporary && adapter_supports_no_persistence
}

/// The provider has initialized a session whose context exists only in the live process.
pub(crate) fn has_ephemeral_context(chat: &Chat) -> bool {
    chat.vendor_session_ephemeral && chat.vendor_session_id.is_some()
}

/// The per-spawn no-persistence decision, exposed as the single call
/// `lifecycle_manager::spawn_prep`'s `resolve_spawn_plan` makes into this
/// module (`should_start_without_persistence` stays private — nothing outside
/// this module needs the bare boolean).
pub fn no_persistence_for_spawn(temporary: bool, adapter_supports_no_persistence: bool) -> bool {
    should_start_without_persistence(temporary, adapter_supports_no_persistence)
}

/// The context-loss transition, applied to `chat` IN PLACE: when a dead
/// ephemeral session is detected, clears the resume target and stamps
/// `context_lost_at`, returning `true` so the caller knows to persist +
/// broadcast the change. A no-op (returns `false`) otherwise. This is the
/// pure half of `lifecycle_manager::ChatLifecycleManager::mark_context_lost_if_needed`
/// — the DB write, active-cell mirror and broadcast stay there (they need the
/// deps seam and the active-chat cell this module does not have access to).
pub(crate) fn take_context_loss(chat: &mut Chat, now: &str) -> bool {
    if !has_ephemeral_context(chat) {
        return false;
    }
    chat.context_lost_at = Some(now.to_string());
    chat.vendor_session_id = None;
    chat.session_file_path = None;
    chat.vendor_session_ephemeral = false;
    true
}
