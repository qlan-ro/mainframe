//! Mouse movement and dragging alone should never hold phone alerts.

use objc2_core_foundation::{CFBoolean, CFDictionary, CFString, CFType};
use objc2_core_graphics::{
    CGEventSource, CGEventSourceStateID, CGEventType, CGSessionCopyCurrentDictionary,
};

pub fn system_idle_seconds() -> f64 {
    idle_seconds(session_away(), |event| {
        CGEventSource::seconds_since_last_event_type(CGEventSourceStateID::HIDSystemState, event)
    })
}

fn session_away() -> bool {
    let Some(session) = CGSessionCopyCurrentDictionary() else {
        return false;
    };
    // SAFETY: Quartz session dictionaries map string keys to Core Foundation objects.
    session_away_from_flags(unsafe { session.cast_unchecked() })
}

fn session_away_from_flags(session: &CFDictionary<CFString, CFType>) -> bool {
    let flag = |name| {
        session
            .get(&CFString::from_str(name))
            .and_then(|value| value.downcast_ref::<CFBoolean>().map(CFBoolean::value))
    };
    flag("CGSSessionScreenIsLocked") == Some(true) || flag("kCGSSessionOnConsoleKey") == Some(false)
}

fn idle_seconds(away: bool, age: impl Fn(CGEventType) -> f64) -> f64 {
    if away {
        return f64::INFINITY;
    }
    [
        CGEventType::KeyDown,
        CGEventType::FlagsChanged,
        CGEventType::LeftMouseDown,
        CGEventType::RightMouseDown,
        CGEventType::OtherMouseDown,
        CGEventType::ScrollWheel,
    ]
    .into_iter()
    .map(age)
    .fold(f64::INFINITY, f64::min)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::presence::{classify, Presence};

    #[test]
    fn mouse_motion_alone_does_not_hold_phone_alerts() {
        let seconds = idle_seconds(false, |event| match event {
            CGEventType::MouseMoved
            | CGEventType::LeftMouseDragged
            | CGEventType::RightMouseDragged
            | CGEventType::OtherMouseDragged
            | CGEventType(u32::MAX) => 1.0,
            _ => 600.0,
        });
        assert_eq!(classify(seconds), Presence::Idle);
    }

    #[test]
    fn a_locked_or_switched_out_session_overrides_recent_input() {
        let locked = CFString::from_str("CGSSessionScreenIsLocked");
        let console = CFString::from_str("kCGSSessionOnConsoleKey");
        let yes: &CFType = CFBoolean::new(true).as_ref();
        let no: &CFType = CFBoolean::new(false).as_ref();
        for (name, keys, values, expected) in [
            (
                "locked",
                vec![&*locked, &*console],
                vec![yes, yes],
                Presence::Idle,
            ),
            ("switched out", vec![&*console], vec![no], Presence::Idle),
            (
                "unlocked",
                vec![&*locked, &*console],
                vec![no, yes],
                Presence::Active,
            ),
            ("missing flags", vec![], vec![], Presence::Active),
        ] {
            let session = CFDictionary::<CFString, CFType>::from_slices(&keys, &values);
            let seconds = idle_seconds(session_away_from_flags(&session), |_| 1.0);
            assert_eq!(classify(seconds), expected, "{name}");
        }
    }

    #[test]
    fn recent_keys_clicks_and_scrolling_keep_the_desktop_active() {
        for recent in [
            CGEventType::KeyDown,
            CGEventType::FlagsChanged,
            CGEventType::LeftMouseDown,
            CGEventType::RightMouseDown,
            CGEventType::OtherMouseDown,
            CGEventType::ScrollWheel,
        ] {
            let seconds = idle_seconds(false, |event| if event == recent { 1.0 } else { 600.0 });
            assert_eq!(classify(seconds), Presence::Active, "{recent:?}");
        }
    }
}
