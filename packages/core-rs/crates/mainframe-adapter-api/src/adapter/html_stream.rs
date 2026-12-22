/// An HTML document the model is writing, read out of its tool call's input as that input streams.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HtmlStreamEvent {
    Started {
        tool_call_id: String,
        /// The file's name, when the call writes a file.
        title: Option<String>,
    },
    Appended(String),
    /// The input is complete. The document stays until its turn ends.
    Finished,
}
