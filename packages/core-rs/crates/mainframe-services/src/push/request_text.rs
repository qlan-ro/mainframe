use super::truncate_with_ellipsis;
use mainframe_types::adapter::ControlRequest;
use std::path::Path;

/// Enough to check a long command, and still small in a list of sessions.
const MAX_CHARS: usize = 4000;

/// What the request asks, as written, for the owner's own clients: the first question, the
/// command or the file. `None` for a plan and for tools whose input isn't for a list. Never
/// goes into a push or on disk, since a command can hold a secret. A file in `folder`, where
/// the session works, goes by its path from there.
pub fn request_text(request: &ControlRequest, folder: Option<&str>) -> Option<String> {
    let text = asked(request, folder)?;
    let text = text.trim();
    (!text.is_empty()).then(|| truncate_with_ellipsis(text, MAX_CHARS))
}

fn asked(request: &ControlRequest, folder: Option<&str>) -> Option<String> {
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
            let inside = folder.and_then(|folder| Path::new(path).strip_prefix(folder).ok());
            let path = inside.and_then(Path::to_str).unwrap_or(path);
            Some(format!("{tool} {path}"))
        }
    }
}
