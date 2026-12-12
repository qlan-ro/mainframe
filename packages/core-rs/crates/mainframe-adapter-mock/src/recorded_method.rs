use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// Declares `RecordedMethod` and its wire names from one table, so the enum,
/// `as_str` and the parser cannot drift apart.
macro_rules! recorded_methods {
    ($($variant:ident => $wire:literal),+ $(,)?) => {
        /// A fixture line's `method`: a `SessionSink` callback (`on*`), an input
        /// marker, or a fixture-only step. Unknown names survive a round trip.
        #[derive(Debug, Clone, PartialEq, Eq)]
        pub enum RecordedMethod {
            $($variant,)+
            Unknown(String),
        }

        impl RecordedMethod {
            pub fn as_str(&self) -> &str {
                match self {
                    $(Self::$variant => $wire,)+
                    Self::Unknown(value) => value,
                }
            }
        }

        impl From<&str> for RecordedMethod {
            fn from(value: &str) -> Self {
                match value {
                    $($wire => Self::$variant,)+
                    value => Self::Unknown(value.to_string()),
                }
            }
        }
    };
}

recorded_methods! {
    OnInit => "onInit",
    OnMessage => "onMessage",
    OnToolResult => "onToolResult",
    OnPermission => "onPermission",
    OnPermissionCancelled => "onPermissionCancelled",
    OnResult => "onResult",
    OnExit => "onExit",
    OnError => "onError",
    OnCompact => "onCompact",
    OnCompactStart => "onCompactStart",
    OnContextUsage => "onContextUsage",
    OnPlanFile => "onPlanFile",
    OnSkillFile => "onSkillFile",
    OnQueuedProcessed => "onQueuedProcessed",
    OnTodoUpdate => "onTodoUpdate",
    OnPrDetected => "onPrDetected",
    OnCliMessage => "onCliMessage",
    OnSkillLoaded => "onSkillLoaded",
    OnSubagentChild => "onSubagentChild",
    OnTrustRequired => "onTrustRequired",
    OnProviderQuota => "onProviderQuota",
    OnApiRetry => "onApiRetry",
    OnMessagePartial => "onMessagePartial",
    OnWorkflowRun => "onWorkflowRun",
    SendMessage => "sendMessage",
    Interrupt => "interrupt",
    RespondToPermission => "respondToPermission",
    McpCall => "mcp_call",
}

impl std::fmt::Display for RecordedMethod {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

impl Serialize for RecordedMethod {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for RecordedMethod {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Ok(String::deserialize(deserializer)?.as_str().into())
    }
}
