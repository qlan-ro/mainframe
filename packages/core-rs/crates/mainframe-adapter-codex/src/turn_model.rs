use mainframe_adapter_api::AdapterError;

pub(crate) fn non_empty(v: Option<&str>) -> Option<&str> {
    v.map(str::trim).filter(|s| !s.is_empty())
}

pub(crate) fn resolve_turn_model(
    configured: Option<&str>,
    reported: Option<&str>,
) -> Result<String, AdapterError> {
    non_empty(configured)
        .or_else(|| non_empty(reported))
        .map(str::to_owned)
        .ok_or(AdapterError::Unavailable("Codex did not report a model. Select a model in the composer or check the Codex configuration."))
}
