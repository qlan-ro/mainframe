use super::*;

#[test]
fn terminal_create_opts_requires_all_fields() {
    let json = r#"{"id":"t1","cwd":"/tmp","cols":80,"rows":24}"#;
    let opts: TerminalCreateOpts = serde_json::from_str(json).unwrap();
    assert!(opts.validate().is_ok());
    assert_eq!(serde_json::to_string(&opts).unwrap(), json);
    assert!(serde_json::from_str::<TerminalCreateOpts>(r#"{"id":"t1","cwd":"/tmp"}"#).is_err());
}

#[test]
fn terminal_create_opts_validate_rejects_nonpositive() {
    let opts = TerminalCreateOpts {
        id: "t1".to_string(),
        cwd: "/tmp".to_string(),
        cols: 0,
        rows: 24,
    };
    assert!(opts.validate().is_err());
}

#[test]
fn notify_body_optional() {
    assert_eq!(
        serde_json::to_string(&Notify {
            title: "hi".to_string(),
            body: None
        })
        .unwrap(),
        r#"{"title":"hi"}"#
    );
}

#[test]
fn update_status_discriminated_on_state() {
    let json = r#"{"state":"downloading","percent":42.5}"#;
    let s: UpdateStatus = serde_json::from_str(json).unwrap();
    assert!(matches!(s, UpdateStatus::Downloading { .. }));
    assert_eq!(serde_json::to_string(&s).unwrap(), json);

    let na = r#"{"state":"not-available"}"#;
    let s: UpdateStatus = serde_json::from_str(na).unwrap();
    assert!(matches!(s, UpdateStatus::NotAvailable));
    assert_eq!(serde_json::to_string(&s).unwrap(), na);
}
