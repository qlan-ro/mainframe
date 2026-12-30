//! The stub's small model.
use std::sync::Mutex;

use mainframe_adapter_api::{AdapterError, BoxFuture};

#[derive(Default)]
pub(crate) struct StubWriter {
    pub(crate) answer: Mutex<Option<String>>,
    pub(crate) prompts: Mutex<Vec<String>>,
}

impl StubWriter {
    pub(super) fn write(
        &self,
        prompt: String,
    ) -> BoxFuture<'_, Result<Option<String>, AdapterError>> {
        self.prompts.lock().unwrap().push(prompt);
        let answer = self.answer.lock().unwrap().clone();
        Box::pin(async move { Ok(answer) })
    }
}
