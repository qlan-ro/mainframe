use super::PageOrigins;

#[test]
fn only_the_interface_is_trusted_without_a_token() {
    let origins = PageOrigins::default();
    for (origin, local, with_token) in [
        ("tauri://localhost", true, true),
        ("http://127.0.0.1:39827", false, true),
        ("http://tauri.localhost", false, true),
        ("https://tauri.localhost", false, false),
        ("http://localhost", false, false),
        ("http://localhost:39827", false, false),
        ("http://localhost:5174", false, false),
        ("http://127.0.0.1:31500", false, false),
        ("tauri://localhost:5174", false, false),
        ("tauri://evil", false, false),
        ("http://evil.com", false, false),
        ("null", false, false),
        ("", false, false),
    ] {
        assert_eq!(origins.allows(origin, false), local, "{origin}");
        assert_eq!(origins.allows(origin, true), with_token, "{origin}");
    }
}

#[test]
fn the_phone_serves_its_page_at_the_address_trusted_here() {
    let phone = include_str!("../../../../mobile/lib/transcript-assets.ts");
    let (_, port) = super::PHONE_PAGE_ORIGIN.rsplit_once(':').unwrap();
    assert!(phone.contains(&format!("hostname: '127.0.0.1', port: {port},")));
}

#[test]
fn a_development_address_is_trusted_exactly_as_named() {
    let origins = PageOrigins::with_development("http://localhost:5174, http://127.0.0.1:4317,");
    for (origin, allowed) in [
        ("http://localhost:5174", true),
        ("http://127.0.0.1:4317", true),
        ("tauri://localhost", true),
        ("http://127.0.0.1:5174", false),
        ("http://localhost:4317", false),
        ("https://localhost:5174", false),
        ("http://localhost:51740", false),
        ("", false),
    ] {
        assert_eq!(origins.allows(origin, false), allowed, "{origin}");
    }
}

#[test]
fn a_development_address_must_be_a_page_on_this_computer() {
    for named in [
        "*",
        "null",
        "http://localhost",
        "http://localhost:",
        "http://localhost:*",
        "http://localhost:+80",
        "http://localhost:99999",
        "http://localhost:5174/",
        "https://site.example:443",
        "http://localhost.site.example:80",
        "localhost:5174",
    ] {
        let origins = PageOrigins::with_development(named);
        assert!(!origins.allows(named, true), "{named}");
    }
}
