use super::{Purpose, Request, document::build, paths::Target};
use crate::own_files::OwnFiles;
use std::fs;
use std::path::Path;

mod formatting;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";

fn request(path: &Path, purpose: Purpose) -> Request {
    Request {
        purpose,
        path: path.to_str().unwrap().into(),
        project_id: None,
        chat_id: None,
        folder: None,
    }
}

fn report(dir: &Path) -> Target {
    let path = dir.join("report.html");
    fs::write(&path, "").unwrap();
    Target::open(
        &OwnFiles::default(),
        &request(&path, Purpose::Preview),
        None,
    )
    .unwrap()
    .0
}

#[cfg(unix)]
thread_local! {
    static SWAP: std::cell::Cell<Option<bool>> = const { std::cell::Cell::new(None) };
}

#[cfg(unix)]
pub(super) fn before_open(path: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::symlink;
    if let Some(parent) = SWAP.take() {
        let dir = path.parent().unwrap();
        let other = dir.with_file_name("other");
        if parent {
            fs::rename(dir, dir.with_file_name("original"))?;
            symlink(&other, dir)?;
        } else {
            fs::remove_file(path)?;
            symlink(other.join(path.file_name().unwrap()), path)?;
        }
    }
    Ok(())
}

#[cfg(unix)]
#[test]
fn symlink_substitution_after_validation_blocks_documents_and_omits_assets() {
    for parent in [false, true] {
        for purpose in [Purpose::Source, Purpose::Preview] {
            let temp = tempfile::tempdir().unwrap();
            let base = temp.path().join("base");
            let other = temp.path().join("other");
            fs::create_dir(&base).unwrap();
            fs::create_dir(&other).unwrap();
            let target = report(&base);
            fs::write(other.join("report.html"), "replacement").unwrap();
            fs::write(other.join("icon.png"), PNG).unwrap();
            let sub = base.join("assets");
            fs::create_dir(&sub).unwrap();
            fs::create_dir(base.join("other")).unwrap();
            fs::write(base.join("other/icon.png"), PNG).unwrap();
            fs::write(sub.join("icon.png"), PNG).unwrap();
            SWAP.set(Some(parent));
            let html = build(&target, "<img src='assets/icon.png'>ok".into()).unwrap();
            assert!(html.contains("ok"));
            assert!(!html.contains("data:image"));
            SWAP.set(Some(parent));
            assert!(
                Target::open(&OwnFiles::default(), &request(&target.path, purpose), None).is_err()
            );
        }
    }
}

#[test]
fn hostile_markup_is_rebuilt_from_passive_elements_and_parsed_css() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    let html = r#"<base href="//evil"><meta http-equiv=refresh content="1;url=evil">
        <script>evil()</script><svg><foreignObject>evil</foreignObject></svg><math>evil</math>
        <iframe srcdoc="evil"></iframe><object data="evil"></object>
        <style>@import "evil";.good{color:red; background:u\72l(https://evil);width:evil(1)}
        #heading{font-family:"\3c /style\3e ";display:block}
        .bad{background:image-set("evil" 1x);color:expression(evil)}</style>
        <form action="//evil"><input autofocus onfocus="evil()"></form>
        <a href="//evil" ping="evil">label</a><img src="data:image/png;base64,evil" srcset="evil">
        <p title="&quot;&gt;&lt;b&gt;" onclick="evil()" style="color:blue; background:url('//evil')">
        &lt;script&gt; &amp; text</p>"#;
    let out = build(&target, html.into()).unwrap();
    for forbidden in [
        "evil", "<form", "<script", "<base", "<svg", "<math", "<input", "<iframe", "href=", "src=",
        "@import",
    ] {
        assert!(!out.contains(forbidden), "{forbidden}: {out}");
    }
    assert!(
        out.starts_with("<!doctype html><html><head><meta http-equiv=\"Content-Security-Policy\"")
    );
    assert!(out.contains("color:red;") && out.contains("display:block;"));
    assert!(out.contains("color:blue;") && out.contains("label"));
    assert!(out.contains("&quot;&gt;&lt;b&gt;") && out.contains("&lt;script&gt; &amp; text"));
    assert_eq!(out.matches("</style").count(), 1);
}

#[cfg(unix)]
#[test]
fn stylesheets_resolve_once_and_reject_traversal_and_aliases() {
    use std::os::unix::fs::symlink;
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().join("report");
    fs::create_dir_all(base.join("styles")).unwrap();
    let target = report(&base);
    fs::write(base.join("my icon.PNG"), PNG).unwrap();
    fs::write(dir.path().join("outside.png"), PNG).unwrap();
    fs::write(
        base.join("styles/theme.css"),
        r#"
        td{background:u\72l("../my%20icon.PNG");color:green}
        p{background:url(%2e%2e/my%20icon.PNG)}
    "#,
    )
    .unwrap();
    fs::create_dir(base.join(".gnupg")).unwrap();
    fs::write(base.join(".gnupg/private.png"), PNG).unwrap();
    symlink(base.join(".gnupg/private.png"), base.join("hidden.png")).unwrap();
    symlink(dir.path().join("outside.png"), base.join("escape.png")).unwrap();
    symlink(base.join("my icon.PNG"), base.join(".gnupg/alias.png")).unwrap();
    symlink(base.join(".gnupg"), base.join("masked")).unwrap();
    symlink(dir.path(), base.join("outside")).unwrap();
    fs::write(base.join("wrong.png"), b"GIF89a").unwrap();
    fs::write(base.join("secret.txt"), PNG).unwrap();
    symlink(base.join("secret.txt"), base.join("txt.png")).unwrap();
    let html = r#"<link rel="stylesheet" href="styles/theme.css">
        <img src="/my icon.PNG"><img src="styles%2f..%2fmy icon.PNG">
        <img src="../outside.png"><img src="styles\..\my icon.PNG">
        <img src="masked/alias.png"><img src="outside/report/my%20icon.PNG">
        <img src="escape.png"><img src="wrong.png"><img src="missing.png">
        <img src="hidden.png"><img src=".gnupg/alias.png"><img src="txt.png">
        <table><tr><td>Report</td></tr></table>"#;
    let out = build(&target, html.into()).unwrap();
    assert_eq!(out.matches("data:image").count(), 1, "{out}");
    assert!(out.contains("td{background:url(data:image/png;base64,iVBORw0KGgo=);color:green;}"));
    assert!(out.contains("<td>Report</td>"));
}

#[test]
fn a_page_shows_no_image_from_mainframes_own_folder() {
    let dir = tempfile::tempdir().unwrap();
    let path = report(dir.path()).path;
    fs::create_dir_all(dir.path().join("data/attachments")).unwrap();
    fs::write(dir.path().join("data/icon.png"), PNG).unwrap();
    fs::write(dir.path().join("data/attachments/icon.png"), PNG).unwrap();
    let own = OwnFiles::new([dir.path().join("data")]);
    let (target, _) = Target::open(&own, &request(&path, Purpose::Preview), None).unwrap();
    for (image, shown) in [("data/icon.png", 0), ("data/attachments/icon.png", 1)] {
        let out = build(&target, format!("<img src={image}>")).unwrap();
        assert_eq!(out.matches("data:image").count(), shown, "{image}");
    }
}

#[test]
fn nesting_limit_includes_the_sixty_fourth_element() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    assert!(build(&target, "<div>".repeat(64)).is_ok());
    assert!(build(&target, "<div>".repeat(65)).is_err());
    for nested in ["<ul><li>", "<table><tr><td>"] {
        assert!(build(&target, nested.repeat(33)).is_err(), "{nested}");
    }
}

#[test]
fn every_asset_attempt_counts_including_missing_and_repeated_paths() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    fs::write(dir.path().join("good.png"), PNG).unwrap();
    let mut html = "<img src='missing.png'>".repeat(126);
    html.push_str(&"<img src='good.png'>".repeat(3));
    let out = build(&target, html).unwrap();
    assert_eq!(out.matches("data:image").count(), 2);
}

#[test]
fn per_asset_and_combined_byte_limits_are_inclusive() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    let mib = 1024 * 1024;
    for (name, header, size) in [
        ("ok.png", PNG, 5 * mib),
        ("big.png", PNG, 5 * mib + 1),
        ("ok.css", b"p{color:red}", mib),
        ("big.css", b"p{color:blue}", mib + 1),
    ] {
        let mut bytes = header.to_vec();
        bytes.resize(size, b' ');
        fs::write(dir.path().join(name), bytes).unwrap();
    }
    fs::write(dir.path().join("tail.png"), PNG).unwrap();
    let mut html =
        "<link rel=stylesheet href=big.css><link rel=stylesheet href=ok.css><img src=big.png>"
            .to_owned();
    html.push_str(&"<img src=ok.png>".repeat(3));
    html.push_str("<img src=tail.png>done");
    let out = build(&target, html).unwrap();
    assert!(out.contains("color:red") && !out.contains("color:blue"));
    assert_eq!(out.matches("data:image").count(), 3);
    assert!(!out.contains("iVBORw0KGgo="));
    assert!(out.contains("done"));
}

#[test]
fn repeated_substitutions_must_fit_the_remaining_output() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    fs::write(dir.path().join("icon.png"), PNG).unwrap();
    let tag = "<img src=icon.png><img src=icon.png>";
    let images = build(&target, tag.into()).unwrap();
    let room = 32 * 1024 * 1024 - images.len();
    let text = format!("{}{}", "\"".repeat(room / 6), "x".repeat(room % 6));
    let out = build(&target, format!("{text}{tag}")).unwrap();
    assert_eq!(out.len(), 32 * 1024 * 1024);
    assert_eq!(out.matches("data:image").count(), 2);
    drop(out);
    let out = build(&target, format!("{text}x{tag}")).unwrap();
    assert_eq!(out.matches("data:image").count(), 1);
    assert!(build(&target, format!("{text}{}", "x".repeat(100))).is_err());
}

#[test]
fn a_full_grant_table_recovers_after_redemption() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    let grants = super::tickets::Grants::default();
    let issue = || {
        let request = request(&target.path, Purpose::Preview);
        let (target, _) = Target::open(&OwnFiles::default(), &request, None).unwrap();
        grants.issue(None, request, target)
    };
    let (id, ticket) = issue().unwrap();
    for _ in 1..256 {
        assert!(issue().is_ok());
    }
    assert!(issue().is_err());
    assert!(grants.consume(&id, &ticket, None).is_ok());
    assert!(issue().is_ok());
}

#[tokio::test(start_paused = true)]
async fn reload_waits_for_a_build_slot_but_times_out_under_sustained_load() {
    use super::{Arc, Duration, Semaphore, Service, tickets::Grants};
    use tokio::time::{advance, timeout};

    let service = Service {
        grants: Grants::default(),
        builds: Arc::new(Semaphore::new(1)),
    };
    let active = service.build_permit().await.unwrap();
    let (reload, ()) = tokio::join!(service.build_permit(), async {
        advance(Duration::from_millis(100)).await;
        drop(active);
    });
    let _active = reload.unwrap();
    let result = timeout(Duration::from_secs(3), service.build_permit())
        .await
        .unwrap();
    assert!(matches!(result, Err(super::ApiError::Unavailable(_))));
}
