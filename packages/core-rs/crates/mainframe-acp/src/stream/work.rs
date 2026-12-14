//! Facts about background work and closed gates ride the session's FIFO,
//! behind the frames already queued in front of them.

use super::SessionStream;
use crate::children::WorkFact;
use crate::throttle::ThrottledFrame;

impl SessionStream {
    pub fn push_work(&mut self, fact: WorkFact, now_ms: i64) -> Vec<ThrottledFrame> {
        self.throttle.push_work(now_ms, fact)
    }

    /// A closed gate rides the same FIFO, so it never overtakes its raise.
    pub fn push_settled(&mut self, rpc_id: String, now_ms: i64) -> Vec<ThrottledFrame> {
        self.throttle.push_settled(now_ms, rpc_id)
    }
}
