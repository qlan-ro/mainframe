use crate::Failure;
use std::{
    collections::BTreeMap,
    fmt,
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};

#[derive(Default)]
struct Seen {
    times: BTreeMap<&'static str, Vec<Duration>>,
    failures: Vec<String>,
}

#[derive(Clone, Default)]
pub(crate) struct Stats(Arc<Mutex<Seen>>);

pub(crate) struct Report {
    lines: Vec<String>,
    pub failures: usize,
}

impl Stats {
    fn with(&self, change: impl FnOnce(&mut Seen)) {
        change(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner));
    }

    pub(crate) fn time(&self, kind: &'static str, taken: Duration) {
        self.with(|seen| seen.times.entry(kind).or_default().push(taken));
    }

    pub(crate) fn failure(&self, kind: &str, error: &Failure) {
        self.with(|seen| seen.failures.push(format!("{kind}: {error}")));
    }

    pub(crate) fn report(&self) -> Report {
        let mut report = Report {
            lines: vec![format!(
                "{:<26}{:>8}{:>10}{:>10}{:>10}{:>10}",
                "latency (ms)", "count", "p50", "p95", "p99", "max"
            )],
            failures: 0,
        };
        self.with(|seen| {
            for (kind, times) in &mut seen.times {
                times.sort_unstable();
                let at = |share: f64| {
                    let index = ((times.len() - 1) as f64 * share).round() as usize;
                    times[index].as_secs_f64() * 1000.0
                };
                report.lines.push(format!(
                    "{kind:<26}{:>8}{:>10.1}{:>10.1}{:>10.1}{:>10.1}",
                    times.len(),
                    at(0.5),
                    at(0.95),
                    at(0.99),
                    at(1.0)
                ));
            }
            report.failures = seen.failures.len();
            report.lines.push(format!("failures: {}", report.failures));
            report.lines.extend(seen.failures.iter().take(5).cloned());
        });
        report
    }
}

impl fmt::Display for Report {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.lines.join("\n"))
    }
}
