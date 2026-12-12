use super::{PNG, build, fs, report};

#[test]
fn omitted_end_tags_do_not_count_siblings_as_nested_elements() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    for (parent, item) in [
        ("ul", "<li><p>item"),
        ("ul", "<li><span><em>item"),
        ("article", "<p><strong>item"),
        ("table", "<tr><td><a><span>item"),
        ("article", "<p>item<div>section</div>"),
        ("section", "<p>item"),
        ("dl", "<dt>term<dd>item"),
        ("table", "<tbody><tr><th>head<td>item"),
        ("table", "<tr><td>item"),
        ("tr", "<th>head<td>item"),
        ("table", "<colgroup><col title=item>"),
        ("select", "<optgroup><option>item"),
        ("ruby", "<rt>item<rp>annotation"),
    ] {
        let input = format!("<{parent}>{}</{parent}>", item.repeat(100));
        let out = build(&target, input).unwrap_or_else(|err| panic!("{item}: {err:?}"));
        assert_eq!(out.matches("item").count(), 100, "{item}");
    }
}

#[test]
fn self_closing_svg_children_leave_surrounding_text_intact() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    let paths = "<path d='M0 0'/>".repeat(100);
    let html = format!("<p>before<svg>{paths}<title/><text>hidden</text></svg>after</p>");
    let out = build(&target, html).unwrap();
    assert!(out.contains("<p>beforeafter</p>"), "{out}");
}

#[test]
fn css_variables_keep_case_and_fallbacks_but_cannot_supply_urls() {
    let dir = tempfile::tempdir().unwrap();
    let target = report(dir.path());
    fs::write(dir.path().join("icon.png"), PNG).unwrap();
    let html = r#"<style>:root{--Ink:#123;--gap:2px;--base:var(--Ink,red);
        --bad:url(icon.png);--remote:u\72l("https://evil");--nested:var(--a,url(icon.png));
        --\3c \2f style\3e :blue;--x\3b background:red}
        p{color:var(--base);margin:calc(var(--gap) * 2);background:var(--img,url(icon.png))}</style>
        <p style="--Ink:green;color:var(--Ink, var(--base))">text</p>"#;
    let out = build(&target, html.into()).unwrap();
    for kept in [
        "--Ink:#123;",
        "--base:var(--Ink,red);",
        "color:var(--base);",
        "margin:calc(var(--gap) * 2);",
        "--Ink:green;",
        "color:var(--Ink, var(--base));",
    ] {
        assert!(out.contains(kept), "{kept}: {out}");
    }
    for denied in [
        "--bad:",
        "--remote:",
        "--nested:",
        "evil",
        "background:red",
        "url(",
        "data:image",
    ] {
        assert!(!out.contains(denied), "{denied}: {out}");
    }
    assert_eq!(out.matches("</style").count(), 1);
}
