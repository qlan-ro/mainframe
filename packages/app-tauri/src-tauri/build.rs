fn main() {
    // preview-bridge is inlined (src/preview/bridge_plugin.rs) so its commands
    // get build-time ACL permissions that capabilities/preview.json can grant
    // to remote-origin preview child webviews.
    // credential-approval gets permissions the same way, so that only
    // capabilities/credential-approval.json hands out its commands.
    let attributes = tauri_build::Attributes::new()
        .plugin(
            "preview-bridge",
            tauri_build::InlinedPlugin::new().commands(&[
                "inspect_result",
                "region_result",
                "navigate_event",
                "open_external",
            ]),
        )
        .plugin(
            "credential-approval",
            tauri_build::InlinedPlugin::new().commands(&[
                "show",
                "approve",
                "decline",
                "dismiss",
                "open_session",
                "fit",
            ]),
        );
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
