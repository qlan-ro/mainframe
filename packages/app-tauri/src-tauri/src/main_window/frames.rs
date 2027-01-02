// Wry passes the URL of every frame to on_navigation, without WebKit's target frame.
use block2::DynBlock;
use objc2::rc::Retained;
use objc2::runtime::{NSObject, NSObjectProtocol, ProtocolObject, Sel};
use objc2::{define_class, msg_send, ClassType, DeclaredClass, MainThreadOnly};
use objc2_web_kit::{
    WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate, WKWebView,
};

type Delegate = ProtocolObject<dyn WKNavigationDelegate>;

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "MainframeNavigationDelegate"]
    #[thread_kind = MainThreadOnly]
    #[ivars = Retained<Delegate>]
    struct Frames;

    unsafe impl NSObjectProtocol for Frames {
        #[unsafe(method(respondsToSelector:))]
        fn responds(&self, selector: Sel) -> bool {
            Self::class().responds_to(selector) || self.ivars().respondsToSelector(selector)
        }
    }

    impl Frames {
        #[unsafe(method(forwardingTargetForSelector:))]
        fn forward(&self, _: Sel) -> &Delegate {
            self.ivars()
        }
    }

    unsafe impl WKNavigationDelegate for Frames {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn decide(
            &self,
            view: &WKWebView,
            action: &WKNavigationAction,
            done: &DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            // Embedded reports already have their own sandbox and frame-src policy.
            if unsafe { action.targetFrame().is_some_and(|frame| !frame.isMainFrame()) } {
                done.call((WKNavigationActionPolicy::Allow,));
            } else {
                unsafe {
                    self.ivars().webView_decidePolicyForNavigationAction_decisionHandler(view, action, done);
                }
            }
        }
    }
);

pub(super) fn install(view: &WKWebView) {
    // WKWebView holds its delegate weakly. Keep it for the life of the main window.
    thread_local! {
        static MAIN: std::cell::Cell<Option<Retained<Frames>>> = const { std::cell::Cell::new(None) };
    }
    unsafe {
        let wry = view.navigationDelegate().expect("missing Wry delegate");
        let frames = Frames::alloc(view.mtm()).set_ivars(wry);
        let delegate: Retained<Frames> = msg_send![super(frames), init];
        view.setNavigationDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        MAIN.set(Some(delegate));
    }
}
