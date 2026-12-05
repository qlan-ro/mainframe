use super::*;
use crate::test_support::{FakeDeps, test_chat};
use crate::types::ActiveChat;
use std::sync::{Arc, Mutex};

#[test]
fn failed_flag_write_preserves_live_transcript_flag() {
    let mut chat = test_chat("c1");
    chat.transcript_missing = Some(false);
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    let shared = ChatShared::new(deps.clone());
    let cell = Arc::new(Mutex::new(ActiveChat::new(chat.clone(), None)));
    shared.active_chats.insert(chat.id.clone(), cell.clone());
    *deps.store.write_failure.lock_recover() = Some("write failed".into());

    apply_flag(&shared, &mut chat, true);

    assert_eq!(chat.transcript_missing, Some(false));
    assert_eq!(cell.lock_recover().chat.transcript_missing, Some(false));
}
