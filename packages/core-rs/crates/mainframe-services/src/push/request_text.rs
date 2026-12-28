use super::truncate_with_ellipsis;
use mainframe_types::adapter::ControlRequest;

/// Enough to check a long command, and still small in a list of sessions.
const MAX_CHARS: usize = 4000;

/// What the request asks, as written, for the owner's own clients: the first question, the
/// command or the file. `None` for a plan and for tools whose input isn't for a list. Never
/// goes into a push or on disk, since a command can hold a secret.
pub fn request_text(request: &ControlRequest) -> Option<String> {
    let text = asked(request)?;
    let text = text.trim();
    (!text.is_empty()).then(|| truncate_with_ellipsis(text, MAX_CHARS))
}

fn asked(request: &ControlRequest) -> Option<String> {
    let input = &request.input;
    match request.tool_name.as_str() {
        "AskUserQuestion" => {
            let first = input.get("questions")?.pointer("/0/question")?;
            first.as_str().map(str::to_owned)
        }
        "ExitPlanMode" => None,
        "Bash" | "command_execution" => input.get("command")?.as_str().map(str::to_owned),
        tool => {
            let path = input.get("file_path")?.as_str()?;
            Some(format!("{tool} {path}"))
        }
    }
}
