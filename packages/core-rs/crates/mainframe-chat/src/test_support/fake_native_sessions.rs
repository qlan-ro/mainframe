//! `create_session`'s bookkeeping: every request is recorded, and a session
//! the test scripted is handed out, one per native session of a composed chat
//! first, then the single scripted session.

use mainframe_adapter_api::AdapterSession;
use mainframe_types::adapter::SessionOptions;
use mainframe_types::sync::LockExt as _;
use std::sync::Arc;

use super::fake_adapters::FakeAdapterPort;

impl FakeAdapterPort {
    pub(crate) fn record_session(
        &self,
        options: SessionOptions,
    ) -> Option<Arc<dyn AdapterSession>> {
        let by_native = options
            .chat_id
            .as_ref()
            .and_then(|id| self.sessions_by_native.lock_recover().get(id).cloned());
        self.created_sessions.lock_recover().push(options);
        by_native.or_else(|| self.session_to_return.lock_recover().clone())
    }
}
