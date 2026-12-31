//! Text and tool calls streamed into a turn that already has thousands of
//! tool calls. Every display update folds and encodes the whole turn, so the
//! work is counted in updates.

use crate::long_turn_support::LongTurn;
use crate::presentation_support::RevisionSurface;
use crate::support::WsClient;
use crate::support::facade::{activate, connect, spawn_facade_server};
use crate::support::tool_timing_adapter::ToolTimingAdapter;
use mainframe_runtime::test_support::poll_until;
use serde_json::json;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc;

const DELTAS: usize = 500;
const PIECE: &str = "a few words of the report ";

/// Nothing here yields to the runtime while pieces arrive, so only the pace
/// decides how many updates they make.
#[tokio::test]
async fn a_burst_into_a_long_turn_shares_a_few_updates_and_loses_nothing() {
    let surface = Arc::new(RevisionSurface::default());
    let mut turn = LongTurn::with_calls(1_000, "chat", surface.clone());
    let before = surface.revisions().len();

    for n in 0..DELTAS {
        if n % 10 == 0 {
            turn.call(&format!("extra-{n}"));
        }
        turn.delta(PIECE);
    }
    let updates = surface.revisions().len() - before;
    assert!(
        updates < DELTAS / 10,
        "{updates} updates for {DELTAS} pieces"
    );

    turn.finish_answer(&PIECE.repeat(DELTAS));
    let whole = turn.full_fold();
    let shown = async || {
        surface
            .revisions()
            .last()
            .is_some_and(|last| last.0 == whole)
    };
    poll_until(Duration::from_secs(60), Duration::from_millis(20), shown)
        .await
        .expect("the held update never went out whole");
}

/// Through the daemon's own hub to one socket client.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "measurement"]
async fn time_per_delta() {
    for (calls, gap) in [10, 1_000, 3_500].map(|n| [(n, 0), (n, 10)]).concat() {
        let facade = spawn_facade_server(Arc::new(ToolTimingAdapter::default())).await;
        let (mut ws, _) = connect(&facade, json!({ "revisionCursors": true })).await;
        activate(&mut ws, &facade, &facade.chat_id, 1).await;
        let mut seen = watch(ws, ["last-call", "THE END"]);
        let hub = facade.server.ctx.chat.facade_hub.as_chat_surface();
        let mut turn = LongTurn::with_calls(calls, &facade.chat_id, hub);
        seen.recv().await.unwrap();

        let mut pace = tokio::time::interval(Duration::from_millis(gap.max(1)));
        let mut spent = Duration::ZERO;
        for _ in 0..DELTAS {
            let start = Instant::now();
            turn.delta(PIECE);
            spent += start.elapsed();
            if gap > 0 {
                pace.tick().await;
            }
        }
        let end = Instant::now();
        turn.finish_answer(&(PIECE.repeat(DELTAS) + "THE END"));
        let shown = seen.recv().await.unwrap() - end;
        let start = Instant::now();
        for n in 0..100 {
            turn.call(&format!("extra-{n}"));
        }
        println!(
            "{calls} calls, a piece every {gap} ms: {:.3} ms a piece, whole answer at the client after {:.0} ms, {:.2} ms a tool call",
            spent.as_secs_f64() * 1e3 / DELTAS as f64,
            shown.as_secs_f64() * 1e3,
            start.elapsed().as_secs_f64() * 10.0,
        );
    }
}

/// When each of `marks`, in order, first reached the client.
fn watch(mut ws: WsClient, marks: [&'static str; 2]) -> mpsc::UnboundedReceiver<Instant> {
    let (seen, times) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        let mut marks = marks.into_iter().peekable();
        while let Some(frame) = ws.read_text().await {
            if marks.next_if(|mark| frame.contains(mark)).is_some()
                && seen.send(Instant::now()).is_err()
            {
                return;
            }
        }
    });
    times
}
