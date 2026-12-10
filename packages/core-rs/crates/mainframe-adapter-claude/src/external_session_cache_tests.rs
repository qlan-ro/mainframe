use super::*;

#[test]
fn a_cached_session_is_served_only_for_the_same_file_version() {
    let meta = ExternalSession {
        session_id: "a".to_string(),
        adapter_id: "claude".to_string(),
        project_path: "/p".to_string(),
        cwd: None,
        first_prompt: None,
        title: None,
        summary: None,
        message_count: None,
        created_at: "x".to_string(),
        modified_at: "x".to_string(),
        git_branch: None,
        model: None,
    };
    let cache = new_external_session_cache();
    std::thread::scope(|scope| {
        let holder = scope.spawn(|| {
            let _guard = cache.lock().unwrap();
            panic!("poison external session cache");
        });
        assert!(holder.join().is_err());
    });
    set_cached(&cache, "a", 100.0, 50, meta.clone());
    for (mtime_ms, size, expected) in [
        (100.0, 50, Some(meta)),
        (200.0, 50, None),
        (100.0, 99, None),
    ] {
        let cached = get_cached(&cache, "a", mtime_ms, size);
        assert_eq!(cached, expected, "{mtime_ms} {size}");
    }
}
