//! Facts about background work ride the session's FIFO, behind the frames
//! already queued in front of them.

use super::SessionStream;
use crate::children::WorkFact;
use crate::throttle::ThrottledFrame;

impl SessionStream {
    pub fn push_work(&mut self, fact: WorkFact, now_ms: i64) -> Vec<ThrottledFrame> {
        self.throttle.push_work(now_ms, fact)
    }
}
