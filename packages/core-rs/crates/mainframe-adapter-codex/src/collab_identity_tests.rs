use super::*;

#[test]
fn a_card_is_named_by_its_task_then_nickname_then_role() {
    let meta = |nickname: Option<&str>| AgentMetadata {
        nickname: nickname.map(str::to_owned),
        role: Some("explorer".to_owned()),
        rollout_path: None,
    };
    let (named, role_only) = (meta(Some("Maxwell")), meta(None));
    for (meta, path, title) in [
        (Some(&named), Some("/root/compute_sum"), "compute sum"),
        (None, Some("/root/compute_sum"), "compute sum"),
        (Some(&named), None, "Maxwell"),
        (Some(&role_only), None, "explorer"),
        (None, None, "Sub-agent"),
        (None, Some("/"), "Sub-agent"),
    ] {
        assert_eq!(card_title(meta, path), title, "{meta:?} {path:?}");
    }
    assert_eq!(agent_name(Some(&named)).as_deref(), Some("Maxwell"));

    for (prompt, line) in [
        (Some("do the thing"), "do the thing"),
        (Some(""), "Maxwell"),
        (None, "Maxwell"),
    ] {
        assert_eq!(card_task_line(prompt, "Maxwell"), line, "{prompt:?}");
    }
}
