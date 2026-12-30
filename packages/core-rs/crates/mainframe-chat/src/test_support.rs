pub use mainframe_adapter_api::test_support::FakeSession;

pub use crate::test_support_chat::{ChatBuilder, test_chat};

mod fake_adapters;
mod fake_asked_calls;
mod fake_deps;
mod fake_events;
mod fake_idle_store;
mod fake_native_sessions;
mod fake_paths;
mod fake_pin;
mod fake_projection;
mod fake_push;
mod fake_rows;
mod fake_scan;
mod fake_short_text;
mod fake_store;
mod fake_workspace;
pub(crate) use fake_adapters::FakeAdapterPort;
pub(crate) use fake_deps::FakeDeps;
#[cfg(test)]
pub(crate) use fake_external::external_session;

/// An empty settings store, for fakes whose every settings read is unset.
pub fn no_settings() -> &'static mainframe_types::settings_kv::MemorySettings {
    static EMPTY: std::sync::LazyLock<mainframe_types::settings_kv::MemorySettings> =
        std::sync::LazyLock::new(Default::default);
    &EMPTY
}

/// `mainframe-chat` and `mainframe-server` both depend on `mainframe-runtime`
/// already, so the tracing capture helper lives there and is re-exported here
/// for the crate's existing `crate::test_support::LogCapture` call sites.
pub use mainframe_runtime::log_capture::LogCapture;

mod presentation;
pub use presentation::presentation_handler;

mod fake_external;

thread_local! {
    static STORAGE_FORBIDDEN: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// While the returned guard lives, a storage call on this thread panics. It
/// stands for a lock that must never wait on the database: the provider's
/// event lock around a queued prompt's final check, and the chat's queue
/// write gate, which that check waits for.
pub(crate) fn forbid_storage() -> StorageForbidden {
    STORAGE_FORBIDDEN.set(STORAGE_FORBIDDEN.get() + 1);
    StorageForbidden(())
}

pub(crate) struct StorageForbidden(());

impl Drop for StorageForbidden {
    fn drop(&mut self) {
        STORAGE_FORBIDDEN.set(STORAGE_FORBIDDEN.get() - 1);
    }
}

/// The fake store's check at the top of each storage call.
pub(crate) fn storage_call(operation: &str) {
    assert!(
        STORAGE_FORBIDDEN.get() == 0,
        "{operation} ran under the provider event lock or the queue write gate"
    );
}

thread_local! {
    pub(crate) static FAIL_QUEUE_READ: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static FAIL_QUEUE_PAUSE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
