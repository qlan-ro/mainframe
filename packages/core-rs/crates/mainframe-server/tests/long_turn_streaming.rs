//! Text and tool calls streamed into a turn that already has thousands of
//! tool calls. Every display update folds and encodes the whole turn, so the
//! work is counted in updates.

use crate::long_turn_support::LongTurn;
use std::time::{Duration, Instant};

const DELTAS: usize = 500;
const PIECE: &str = "a few words of the report ";

/// Nothing here yields to the runtime while pieces arrive, so only the pace
/// decides how many updates they make.
#[tokio::test]
async fn a_burst_into_a_long_turn_shares_a_few_updates_and_loses_nothing() {
    let mut turn = LongTurn::with_calls(1_000);
    turn.state.agent_message_partial.emit_interval_ms = 0;

    for n in 0..DELTAS {
        if n % 10 == 0 {
            turn.call(&format!("extra-{n}"));
        }
        turn.delta(PIECE);
    }
    let updates = turn.viewer.0.lock().unwrap().emissions;
    assert!(updates <= 5, "{updates} updates for {DELTAS} pieces");

    turn.finish_answer(&PIECE.repeat(DELTAS));
    let whole = turn.full_fold();
    turn.shown(&whole).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "measurement"]
async fn time_per_delta() {
    for (calls, gap) in [10, 1_000, 3_500].map(|n| [(n, 0), (n, 10)]).concat() {
        let mut pace = tokio::time::interval(Duration::from_millis(gap.max(1)));
        let mut turn = LongTurn::with_calls(calls);
        turn.state.agent_message_partial.emit_interval_ms = 0;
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
        turn.finish_answer(&PIECE.repeat(DELTAS));
        report(calls, gap, spent, &turn);
        turn.shown(&turn.full_fold()).await;
        let end = end.elapsed().as_secs_f64() * 1e3;
        println!("  last piece to the whole answer shown {end:.0} ms");
        let start = Instant::now();
        for n in 0..100 {
            turn.call(&format!("extra-{n}"));
        }
        let call = start.elapsed().as_secs_f64() * 10.0;
        println!("  tool call {call:.2} ms");
    }
}

fn report(calls: usize, gap: u64, spent: Duration, turn: &LongTurn) {
    let viewer = turn.viewer.0.lock().unwrap();
    let ms = |time: Duration| time.as_secs_f64() * 1e3 / DELTAS as f64;
    println!(
        "{calls} calls, a piece every {gap} ms: {:.3} ms a piece, {} updates; encode {:.3}, log {:.3}, viewer {:.3}, all surface {:.3}",
        ms(spent),
        viewer.emissions,
        ms(viewer.encode),
        ms(viewer.log),
        ms(viewer.viewer),
        ms(viewer.total),
    );
}
