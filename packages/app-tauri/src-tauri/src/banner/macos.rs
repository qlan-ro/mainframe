use std::sync::OnceLock;

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{define_class, msg_send, AnyThread};
use objc2_foundation::{ns_string, NSBundle, NSDictionary, NSError, NSString, NSUUID};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotification,
    UNNotificationPresentationOptions, UNNotificationRequest, UNNotificationResponse,
    UNUserNotificationCenter, UNUserNotificationCenterDelegate,
};
use serde_json::Value;
use tauri::AppHandle;

static APP: OnceLock<AppHandle> = OnceLock::new();

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the type does not implement `Drop`.
    #[unsafe(super(NSObject))]
    #[name = "MainframeBannerDelegate"]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        // macOS shows none for the active app, which Mainframe still is right after its window closed.
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn will_present(
            &self,
            _: &UNUserNotificationCenter,
            _: &UNNotification,
            done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            done.call((
                UNNotificationPresentationOptions::Banner | UNNotificationPresentationOptions::List,
            ));
        }

        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn pressed(
            &self,
            _: &UNUserNotificationCenter,
            response: &UNNotificationResponse,
            done: &DynBlock<dyn Fn()>,
        ) {
            if let Some(app) = APP.get() {
                match opens(response) {
                    Some(opens) => crate::arrivals::arrive(app, "banner", opens),
                    None => crate::main_window::bring_forward(app),
                }
            }
            done.call(());
        }
    }
);

impl Delegate {
    fn new() -> Retained<Self> {
        // SAFETY: the plain initializer of NSObject.
        unsafe { msg_send![Self::alloc(), init] }
    }
}

fn opens(response: &UNNotificationResponse) -> Option<Value> {
    let info = response.notification().request().content().userInfo();
    let text = info.objectForKey(ns_string!("opens"))?;
    let text = text.downcast::<NSString>().ok()?;
    serde_json::from_str(&text.to_string()).ok()
}

/// The system's centre, which only a bundled app has: outside a bundle, asking for it ends the process.
fn center() -> Option<Retained<UNUserNotificationCenter>> {
    NSBundle::mainBundle().bundleIdentifier()?;
    Some(UNUserNotificationCenter::currentNotificationCenter())
}

/// Hears about pressed banners, the one that started the app included.
pub fn listen(app: &AppHandle) {
    let Some(center) = center() else { return };
    if APP.set(app.clone()).is_err() {
        return;
    }
    let delegate = Delegate::new();
    center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
    // The centre holds it weakly, and it is needed as long as the app runs.
    std::mem::forget(delegate);
}

pub(super) fn show(title: String, body: String, opens: Option<Value>) {
    let Some(center) = center() else {
        tracing::debug!("no banners outside an app bundle");
        return;
    };
    let answered = RcBlock::new(move |granted: Bool, _: *mut NSError| {
        if granted.as_bool() {
            add(&title, &body, opens.as_ref());
        } else {
            tracing::info!("banners are off for Mainframe in System Settings");
        }
    });
    center.requestAuthorizationWithOptions_completionHandler(
        UNAuthorizationOptions::Alert,
        &answered,
    );
}

fn add(title: &str, body: &str, opens: Option<&Value>) {
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(title));
    content.setBody(&NSString::from_str(body));
    if let Some(opens) = opens {
        let opens = NSString::from_str(&opens.to_string());
        let info = NSDictionary::from_slices(&[ns_string!("opens")], &[&*opens]);
        // SAFETY: a dictionary of strings is a property list.
        unsafe { content.setUserInfo(info.cast_unchecked()) };
    }
    let id = NSUUID::new().UUIDString();
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(&id, &content, None);
    UNUserNotificationCenter::currentNotificationCenter()
        .addNotificationRequest_withCompletionHandler(&request, None);
}
