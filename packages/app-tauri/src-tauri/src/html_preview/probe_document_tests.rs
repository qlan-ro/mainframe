use super::*;

const LOCAL: &str = "http://127.0.0.1:31415/health";

fn document(raw: &str) -> String {
    probe_document(&ProbeTarget::parse(raw).expect("valid target"))
}

#[test]
fn accepts_local_and_remote_health_checks() {
    for raw in [
        LOCAL,
        "http://localhost:31415/health",
        "https://daemon.example.test/health",
        "https://daemon.example.test/mainframe/health",
    ] {
        assert!(ProbeTarget::parse(raw).is_ok(), "{raw}");
    }
}

#[test]
fn refuses_anything_but_a_plain_health_url() {
    for raw in [
        "",
        "not a url",
        "javascript:alert(1)//health",
        "data:text/html,<p>/health",
        "file:///health",
        "mfpreview://localhost/health",
        "http://127.0.0.1:31415/",
        "http://127.0.0.1:31415/api/chats",
        "http://user:pass@127.0.0.1:31415/health",
        "http://127.0.0.1:31415/health?x=1",
        "http://127.0.0.1:31415/health#frag",
        "http://127.0.0.1:31415/health</script><script>",
    ] {
        assert!(ProbeTarget::parse(raw).is_err(), "{raw}");
    }
}

#[test]
fn the_document_is_the_hosts_probe_with_only_the_target_filled_in() {
    let doc = document(LOCAL);
    assert!(doc.starts_with("<!doctype html><html><head><meta charset=\"utf-8\">"));
    assert!(doc.contains(&format!(
        "<meta http-equiv=\"Content-Security-Policy\" content=\"{}\">",
        meta_policy()
    )));
    assert!(doc.contains("var target = \"http://127.0.0.1:31415/health\";"));
    assert!(doc.contains("window.location.href = \"mfpreview://localhost/probe-navigation\";"));
    assert!(doc.contains("window.__mfProbeReport = {"));
    assert!(doc.contains("<script>window.__mfInlineScripts=true</script>"));
    assert!(
        !doc.contains("__MF_PROBE_"),
        "every placeholder is filled in"
    );
    assert_eq!(
        doc.matches("<script").count(),
        2,
        "two inline scripts, no others"
    );
    assert!(!doc.contains("src="), "no external script");
}

#[test]
fn the_meta_policy_is_the_header_policy_without_its_sandbox() {
    assert_eq!(
        format!("{}; sandbox allow-scripts", meta_policy()),
        DOCUMENT_CSP
    );
    assert!(meta_policy().contains("connect-src 'none'"));
}

#[test]
fn the_probe_navigates_to_a_url_the_renderer_does_not_serve() {
    assert!(PROBE_NAVIGATION_URL.starts_with(DOCUMENT_URL));
    assert_ne!(PROBE_NAVIGATION_URL, DOCUMENT_URL);
}

#[test]
fn script_literals_cannot_close_their_script() {
    assert_eq!(script_literal("a</script>"), "\"a\\u003c/script>\"");
    assert_eq!(script_literal("say \"hi\""), "\"say \\\"hi\\\"\"");
}

#[test]
fn the_probe_looks_for_ipc_without_using_it() {
    let doc = document(LOCAL);
    assert!(doc.contains("webkit.messageHandlers"));
    assert!(!doc.contains("postMessage"));
    assert!(!doc.contains("invoke"));
}
