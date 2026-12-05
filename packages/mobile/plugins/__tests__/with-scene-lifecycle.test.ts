import { describe, expect, it } from 'vitest';
import { addSceneDelegate, SCENE_MANIFEST } from '../with-scene-lifecycle';

const APP_DELEGATE_WITH_WINDOW_SETUP = `import Expo
import React
import ReactAppDependencyProvider

@UIApplicationMain
public class AppDelegate: ExpoAppDelegate {
  var window: UIWindow?
  var reactNativeFactory: RCTReactNativeFactory?

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()
    reactNativeFactory = factory
    bindReactNativeFactory(factory)

#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`;

const APP_DELEGATE_WITHOUT_WINDOW_SETUP = `import Expo

@UIApplicationMain
public class AppDelegate: ExpoAppDelegate {
  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`;

describe('addSceneDelegate', () => {
  it('removes the UIWindow scene-less setup block', () => {
    const result = addSceneDelegate(APP_DELEGATE_WITH_WINDOW_SETUP);

    expect(result).not.toContain('UIWindow(frame:');
    expect(result).not.toContain('#if os(iOS) || os(tvOS)');
  });

  it('keeps the super.application call intact', () => {
    const result = addSceneDelegate(APP_DELEGATE_WITH_WINDOW_SETUP);

    expect(result).toContain('return super.application(application, didFinishLaunchingWithOptions: launchOptions)');
  });

  it('appends exactly one SceneDelegate class', () => {
    const result = addSceneDelegate(APP_DELEGATE_WITH_WINDOW_SETUP);

    const matches = result.match(/class SceneDelegate: UIResponder, UIWindowSceneDelegate/g) ?? [];
    expect(matches).toHaveLength(1);
  });

  it('is idempotent when applied twice', () => {
    const once = addSceneDelegate(APP_DELEGATE_WITH_WINDOW_SETUP);
    const twice = addSceneDelegate(once);

    expect(twice).toEqual(once);
  });

  it('throws when the window setup block is missing', () => {
    expect(() => addSceneDelegate(APP_DELEGATE_WITHOUT_WINDOW_SETUP)).toThrow(/window setup not found/);
  });
});

describe('SCENE_MANIFEST', () => {
  it('disables multi-scene support', () => {
    expect(SCENE_MANIFEST.UIApplicationSupportsMultipleScenes).toBe(false);
  });

  it('points the application scene role at the generated SceneDelegate', () => {
    const [applicationRole] = SCENE_MANIFEST.UISceneConfigurations.UIWindowSceneSessionRoleApplication;

    expect(applicationRole.UISceneDelegateClassName).toBe('$(PRODUCT_MODULE_NAME).SceneDelegate');
  });
});
