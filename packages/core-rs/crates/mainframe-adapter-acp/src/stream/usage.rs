//! How much of its context the agent has used.

use super::Stream;
use mainframe_adapter_api::SessionSink;
use mainframe_types::adapter::ContextUsage;
use serde_json::Value;

impl Stream {
    /// How much context each listed model takes.
    pub fn windows(&mut self, models: &Value) {
        for model in models["availableModels"].as_array().into_iter().flatten() {
            if let (Some(id), Some(size)) = (
                model["modelId"].as_str(),
                model["_meta"]["totalContextTokens"].as_i64(),
            ) {
                self.windows.insert(id.into(), size);
            }
        }
    }
    /// The context a finished turn left, which Grok tells in its reply to the prompt.
    pub fn context(&self, reply: &Value, sink: Option<&dyn SessionSink>) {
        let size = reply["modelId"].as_str().and_then(|m| self.windows.get(m));
        report(sink, reply["totalTokens"].as_i64(), size.copied());
    }
}

pub fn report(sink: Option<&dyn SessionSink>, used: Option<i64>, size: Option<i64>) {
    if let (Some(s), Some(used), Some(size)) = (sink, used, size)
        && size > 0
    {
        s.on_context_usage(ContextUsage {
            percentage: 100. * used as f64 / size as f64,
            total_tokens: used,
            max_tokens: size,
            ..Default::default()
        });
    }
}
