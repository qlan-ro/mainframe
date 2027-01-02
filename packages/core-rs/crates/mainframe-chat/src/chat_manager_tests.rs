//! project teardown.
//! Chat-manager tests for queueing, recovery, timing, command routing, and

include!("chat_manager_tests_part_1.rs");
include!("chat_manager_tests_part_2.rs");
include!("chat_manager_tests_part_3.rs");
include!("chat_manager_tests_part_4.rs");
include!("chat_manager_tests_part_5.rs");
include!("chat_manager_tests_part_6.rs");
include!("chat_manager_tests_part_7.rs");
include!("chat_manager_tests_part_8.rs");
include!("chat_manager_tests_steer_attachments.rs");

#[path = "chat_manager_tests_asked_calls.rs"]
mod asked_calls;

// Moved out of the include!-ed part 1 for its line cap. rustfmt never reached
// this module tree there; skip it so its files stay as they were.
#[rustfmt::skip]
#[path = "chat_manager_tests_adapter_window.rs"]
mod adapter_window;

#[path = "chat_manager_audit_send_tests.rs"]
mod chat_manager_audit_send_tests;

#[path = "chat_manager_tests_running_work.rs"]
mod running_work;

#[path = "chat_manager_tests_prompt_withdrawal.rs"]
mod prompt_withdrawal;

fn seed_active(mgr: &ChatManager, chat_id: &str, chat: Chat, session: Arc<dyn AdapterSession>) {
    mgr.shared.active_chats.insert(
        chat_id.to_string(),
        Arc::new(Mutex::new(ActiveChat::new(chat, Some(session)))),
    );
}
