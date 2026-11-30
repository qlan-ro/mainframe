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

// Moved out of the include!-ed part 1 for its line cap. rustfmt never reached
// this module tree there; skip it so its files stay as they were.
#[rustfmt::skip]
#[path = "chat_manager_tests_adapter_window.rs"]
mod adapter_window;
