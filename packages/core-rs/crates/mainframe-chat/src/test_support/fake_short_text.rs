//! The small model's half of [`super::FakeDeps`].

use mainframe_adapter_api::BoxFuture;
use mainframe_types::sync::LockExt as _;
use std::sync::Mutex;

#[derive(Default)]
pub(crate) struct FakeShortText {
    /// What `write_short` answers.
    pub(crate) answer: Mutex<Option<String>>,
    /// The prompt of every `write_short` call, in order.
    pub(crate) prompts: Mutex<Vec<String>>,
}

impl FakeShortText {
    pub(super) fn write(&self, prompt: &str) -> BoxFuture<'_, Option<String>> {
        self.prompts.lock_recover().push(prompt.to_owned());
        let answer = self.answer.lock_recover().clone();
        Box::pin(async move { answer })
    }
}
