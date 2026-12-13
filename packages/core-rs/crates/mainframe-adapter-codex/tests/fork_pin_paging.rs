use super::*;
use mainframe_adapter_api::FORK_CUT_NOT_FOUND_REASON;
use serde_json::json;

fn turn(id: usize, status: &str) -> Value {
    json!({"id":format!("turn-{id}"), "status":status,
        "items":[{"type":"userMessage", "id":format!("u{id}"), "text":"prompt"}]})
}

fn paged_server(pages: &[Value]) -> String {
    let mut cases = String::new();
    for (index, data) in pages.iter().enumerate() {
        let cursor = (index + 1 < pages.len()).then(|| (index + 1).to_string());
        let page = json!({"data":data, "nextCursor":cursor});
        let key = if index == 0 {
            "".into()
        } else {
            index.to_string()
        };
        cases.push_str(&format!(
            r#"        '{key}') printf '{{"id":%s,"result":{page}}}\n' "$id" ;;
"#
        ));
    }
    format!(
        r#"    thread/turns/list)
      cursor=$(printf '%s' "$line" | sed -n 's/.*"cursor":"\([^"]*\)".*/\1/p')
      case "$cursor" in
{cases}      esac
      ;;"#
    )
}

#[tokio::test]
async fn fork_pins_stop_at_the_required_turn_and_keep_page_order() {
    let pages = [
        json!([
            turn(6, "inProgress"),
            turn(5, "completed"),
            turn(4, "completed")
        ]),
        json!([turn(3, "completed"), turn(2, "inProgress")]),
        json!([turn(1, "completed")]),
    ];
    let no_point = Err(ForkPinError::PointNotFound(
        FORK_CUT_NOT_FOUND_REASON.into(),
    ));
    let first = Err(ForkPinError::PointNotFound(
        "Nothing before this message to fork".into(),
    ));
    for (name, cut, expected, reads) in [
        ("whole chat skips live tail", None, Ok(Some("turn-5")), 1),
        ("same page predecessor", Some("u5"), Ok(Some("turn-4")), 1),
        ("cross page predecessor", Some("u4"), Ok(Some("turn-3")), 2),
        ("live predecessor rejected", Some("u3"), no_point.clone(), 2),
        ("cut in live turn", Some("u2"), Ok(Some("turn-1")), 3),
        ("first turn", Some("u1"), first, 3),
        ("missing message", Some("missing"), no_point, 3),
    ] {
        check_pin(name, &pages, cut, expected, reads).await;
    }
}

#[tokio::test]
async fn whole_chat_pins_handle_empty_or_unsettled_pages() {
    check_pin(
        "no settled turn",
        &[json!([turn(1, "inProgress")])],
        None,
        Ok(None),
        1,
    )
    .await;
    check_pin("empty thread", &[json!([])], None, Ok(None), 1).await;
    check_pin(
        "settled turn on older page",
        &[
            json!([turn(2, "inProgress")]),
            json!([turn(1, "completed")]),
        ],
        None,
        Ok(Some("turn-1")),
        2,
    )
    .await;
}

async fn check_pin(
    name: &str,
    pages: &[Value],
    cut: Option<&str>,
    expected: Result<Option<&str>, ForkPinError>,
    reads: usize,
) {
    let dir = tempdir().unwrap();
    let capture = dir.path().join("capture.jsonl");
    let fake = write_fake_app_server(dir.path(), &capture, &paged_server(pages));
    let mut request = cut_request(dir.path().to_str().unwrap(), "unused", "unused");
    request.cut = cut.map(|id| ForkCut {
        vendor_message_id: id.into(),
    });
    let result = adapter_with(&fake).pin_fork_point(request).await;
    assert_eq!(
        result.map(|pin| pin.last_turn_id),
        expected.map(|id| id.map(str::to_owned)),
        "{name}"
    );
    let requests = captured_requests(&capture);
    let pages = requests_with_method(&requests, "thread/turns/list");
    assert_eq!(pages.len(), reads, "{name}");
    assert!(
        pages.iter().all(|page| page["params"]["limit"] == 100),
        "{name}"
    );
    assert!(
        requests_with_method(&requests, "thread/read").is_empty(),
        "{name}"
    );
}
