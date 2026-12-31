//! Domain model for Automations v2 — serde shapes are the ratified wire
//! contract.

pub(crate) mod automation;
pub(crate) mod catalog;
pub(crate) mod comparators;
pub(crate) mod condition;
pub(crate) mod form;
mod issue;
mod missing_parts;
mod saved_steps;
pub(crate) mod scope;
pub(crate) mod scoped_walk;
pub(crate) mod step;
mod step_verbs;
pub(crate) mod template;
pub(crate) mod token;
pub(crate) mod trigger;
pub(crate) mod validate;
pub(crate) mod validate_breaks;
pub(crate) mod validate_concurrency;
pub(crate) mod validate_variables;

pub use automation::{AutomationCreateInput, AutomationDefinition, AutomationScope};
pub use condition::{Comparator, ConditionMatch, ConditionRow, ConditionValue, ScalarValue};
pub use form::{AutomationFormField, FormFieldType, ShowWhen};
pub use issue::{ValidationError, ValidationLevel};
pub use step::{
    BreakStep, IfBlock, LoopBlock, LoopMode, ParallelBlock, RepeatBlock, RetryBlock, Step,
};
pub(crate) use step::{MAX_REPEAT_ITEMS, find_step_by_id};
pub use step_verbs::{
    AskAgentStep, AskMeStep, ExpectedOutput, ExpectedOutputType, NotifyStep, OutputAs,
    RunActionStep, SetVariableStep, WaitStep, WorktreeSpec,
};
pub use template::{ChipPart, ChipText};
pub use token::{TOKEN_STEP_BUILTIN, TOKEN_STEP_CURRENT, TOKEN_STEP_TRIGGER, TokenRef};
pub use trigger::{
    AutomationEventName, DailySchedule, EventTrigger, EveryNHoursSchedule, OnMissed, OnceSchedule,
    SchedulePattern, ScheduleTrigger, Trigger, WebhookPreset, WebhookRegistration, WebhookTrigger,
    WeekdaysSchedule, WeeklySchedule,
};
pub use validate::{validate, validate_save};

/// `skip_serializing_if` helper for wire-optional booleans that default false
/// (`keepGoing`).
pub(crate) fn is_false(value: &bool) -> bool {
    !*value
}

#[cfg(test)]
mod serde_tests;

#[cfg(test)]
mod missing_parts_tests;
#[cfg(test)]
mod validate_loop_tests;
#[cfg(test)]
mod validate_tests;
