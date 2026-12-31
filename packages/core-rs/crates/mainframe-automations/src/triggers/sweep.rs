//! Sweep-driven schedule triggers. No timers-per-schedule and no
//! stored next-fire state (locked decision: derived, not stored): every 30 s
//! the sweep recomputes each enabled schedule's latest occurrence ≤ now and
//! offers it to the runs table — the `uq_runs_dedup` unique index, keyed
//! `<triggerId>|<scheduledFor>`, is what makes re-offers of an already-fired
//! slot lose deterministically. Survives restarts and laptop sleep with
//! zero extra tables.

use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use chrono::{DateTime, FixedOffset, Local, TimeZone};

use mainframe_types::sync::LockExt as _;

use crate::domain::{OnMissed, ScheduleTrigger, Trigger};
use crate::ports::Clock;
use crate::scheduler::{latest_occurrence_at_or_before, scheduled_for_string};
use crate::store::{
    AutomationLateStart, AutomationRecord, AutomationStore, MissedRun, RunTriggerContext,
    RunTriggerKind,
};

use super::fire::TriggerFirer;
use super::missed::Watch;

/// A fire more than this late is a missed slot handled by `onMissed`
/// (stale means strictly greater than the window).
const FRESH_WINDOW_MS: i64 = 5 * 60_000;

pub const SWEEP_INTERVAL: Duration = Duration::from_secs(30);

pub struct ScheduleSweeper<Tz: TimeZone = Local> {
    automations: AutomationStore,
    firer: Arc<TriggerFirer>,
    /// Occurrences need the zone's rules: a bare offset knows no clock changes.
    zone: Tz,
    watch: StdMutex<Watch>,
}

struct Slot<'a> {
    trigger: &'a ScheduleTrigger,
    due_at: i64,
    late: bool,
    scheduled_for: String,
}

impl Slot<'_> {
    fn key(&self) -> String {
        format!("{}|{}", self.trigger.id, self.scheduled_for)
    }
}

impl<Tz> ScheduleSweeper<Tz>
where
    Tz: TimeZone + Send + Sync + 'static,
    Tz::Offset: Send + Sync,
{
    pub fn new(automations: AutomationStore, firer: Arc<TriggerFirer>, zone: Tz) -> Self {
        Self {
            automations,
            firer,
            zone,
            watch: StdMutex::default(),
        }
    }

    /// Offers every enabled schedule's current slot. All failures log and
    /// continue — one broken automation must not starve the rest.
    pub async fn sweep(&self, now: DateTime<FixedOffset>) {
        let enabled = match self.automations.list_enabled().await {
            Ok(enabled) => enabled,
            Err(err) => {
                tracing::error!(error = %err, "listing automations failed");
                return;
            }
        };
        let now = now.with_timezone(&self.zone);
        let watch = self.watch.lock_recover().tick(now.timestamp_millis());
        for automation in &enabled {
            let slots = self.open_slots(automation, &now).await;
            self.offer(automation, slots, watch).await;
        }
    }

    /// The current slot of each schedule that has neither run nor been let go.
    async fn open_slots<'a>(
        &self,
        automation: &'a AutomationRecord,
        now: &DateTime<Tz>,
    ) -> Vec<Slot<'a>> {
        let mut slots = Vec::new();
        for trigger in &automation.definition.triggers {
            let Trigger::Schedule(trigger) = trigger else {
                continue;
            };
            let latest = match latest_occurrence_at_or_before(&trigger.schedule, now) {
                Ok(Some(latest)) => latest,
                Ok(None) => continue,
                Err(err) => {
                    tracing::warn!(
                        automation_id = automation.id,
                        trigger_id = trigger.id,
                        error = %err,
                        "occurrence computation failed"
                    );
                    continue;
                }
            };
            let due_at = latest.timestamp_millis();
            if due_at < automation.updated_at {
                continue;
            }
            let slot = Slot {
                trigger,
                due_at,
                late: is_late(due_at, now.timestamp_millis()),
                scheduled_for: scheduled_for_string(&latest),
            };
            match self.automations.settled(&automation.id, &slot.key()).await {
                Ok(true) => {}
                Ok(false) => slots.push(slot),
                Err(err) => {
                    tracing::error!(automation_id = automation.id, error = %err, "reading a slot failed");
                }
            }
        }
        slots
    }

    /// Fires what is on time. Of what is late, at most the latest starts, however many times were missed.
    async fn offer(&self, automation: &AutomationRecord, slots: Vec<Slot<'_>>, watch: Watch) {
        if slots.is_empty() || !self.armed(&automation.id).await {
            return;
        }
        let (mut late, fresh): (Vec<_>, Vec<_>) = slots.into_iter().partition(|slot| slot.late);
        late.sort_by_key(|slot| slot.due_at);
        let make_up = late
            .iter()
            .rposition(|slot| slot.trigger.on_missed == OnMissed::RunOnce)
            .filter(|_| fresh.is_empty())
            .map(|at| late.remove(at));
        let missed = late
            .last()
            .filter(|_| make_up.is_none() && fresh.is_empty())
            .map(|slot| MissedRun {
                due_at: slot.due_at,
                reason: watch.reason(slot.due_at),
            });
        let keys: Vec<_> = late.iter().map(Slot::key).collect();
        if !keys.is_empty()
            && let Err(err) = self.automations.let_go(&automation.id, keys, missed).await
        {
            tracing::error!(automation_id = automation.id, error = %err, "recording a missed run failed");
        }
        for slot in fresh.iter().chain(&make_up) {
            self.fire(automation, slot, watch).await;
        }
    }

    /// The time of an automation whose project was removed stays open until the project is back.
    async fn armed(&self, id: &str) -> bool {
        match self.automations.armed(id).await {
            Ok(armed) => armed.is_some(),
            Err(err) => {
                tracing::error!(automation_id = id, error = %err, "reading an automation failed");
                false
            }
        }
    }

    async fn fire(&self, automation: &AutomationRecord, slot: &Slot<'_>, watch: Watch) {
        let context = RunTriggerContext {
            kind: RunTriggerKind::Schedule,
            trigger_id: Some(slot.trigger.id.clone()),
            scheduled_for: Some(slot.scheduled_for.clone()),
            late: slot.late.then(|| AutomationLateStart {
                due_at: slot.due_at,
                reason: watch.reason(slot.due_at),
            }),
            ..RunTriggerContext::manual()
        };
        if let Err(err) = self
            .firer
            .fire_run(&automation.id, context, Some(slot.key()))
            .await
        {
            tracing::error!(
                automation_id = automation.id,
                trigger_id = slot.trigger.id,
                error = %err,
                "fire failed"
            );
        }
    }

    /// The 30 s driver the facade arms at boot. `Delay` tick behavior: after a
    /// laptop sleep the missed ticks collapse into one sweep — the dedup index
    /// makes that sweep fire each slot at most once.
    pub fn spawn(self: Arc<Self>, clock: Arc<dyn Clock>) -> tokio::task::JoinHandle<()> {
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(SWEEP_INTERVAL);
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                interval.tick().await;
                self.sweep(clock.now()).await;
            }
        })
    }
}

fn is_late(slot: i64, now: i64) -> bool {
    now - slot > FRESH_WINDOW_MS
}

pub(crate) fn eligible(updated: i64, trigger: &ScheduleTrigger, slot: i64, now: i64) -> bool {
    slot >= updated && (!is_late(slot, now) || trigger.on_missed != OnMissed::Skip)
}
