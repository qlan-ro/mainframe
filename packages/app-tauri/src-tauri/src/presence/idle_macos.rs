//! Mouse movement and dragging alone should never hold phone alerts.

use objc2_core_foundation::{CFBoolean, CFString, CFType};
use objc2_core_graphics::{
    CGEventSource, CGEventSourceStateID, CGEventType, CGSessionCopyCurrentDictionary,
};

pub fn system_idle_seconds() -> f64 {
    idle_seconds(screen_locked(), |event| {
        CGEventSource::seconds_since_last_event_type(CGEventSourceStateID::HIDSystemState, event)
    })
}

fn screen_locked() -> bool {
    let Some(session) = CGSessionCopyCurrentDictionary() else {
        return false;
    };
    // SAFETY: Quartz session dictionaries map string keys to Core Foundation objects.
    let session = unsafe { session.cast_unchecked::<CFString, CFType>() };
    session
        .get(&CFString::from_str("CGSSessionScreenIsLocked"))
        .is_some_and(|value| {
            value
                .downcast_ref::<CFBoolean>()
                .is_some_and(CFBoolean::value)
        })
}

fn idle_seconds(locked: bool, age: impl Fn(CGEventType) -> f64) -> f64 {
    if locked {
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
    fn locking_the_screen_overrides_recent_input() {
        assert_eq!(classify(idle_seconds(true, |_| 1.0)), Presence::Idle);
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
