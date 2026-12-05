import { describe, expect, it } from 'vitest';
import { raisePodMinimum } from '../with-pod-min-ios';

const PODFILE_WITH_POST_INSTALL = `platform :ios, '15.1'

target 'MyApp' do
  use_expo_modules!

  post_install do |installer|
    react_native_post_install(installer)
  end
end
`;

const PODFILE_WITHOUT_POST_INSTALL = `platform :ios, '15.1'

target 'MyApp' do
  use_expo_modules!
end
`;

describe('raisePodMinimum', () => {
  it('raises pod deployment targets below the app minimum', () => {
    const result = raisePodMinimum(PODFILE_WITH_POST_INSTALL, '16.0');

    expect(result).toContain("IPHONEOS_DEPLOYMENT_TARGET'] = '16.0' if");
    expect(result).toContain('.to_f < 16.0');
  });

  it('inserts the snippet right after post_install, before react_native_post_install', () => {
    const result = raisePodMinimum(PODFILE_WITH_POST_INSTALL, '16.0');

    const postInstallIndex = result.indexOf('post_install do |installer|');
    const snippetIndex = result.indexOf("IPHONEOS_DEPLOYMENT_TARGET'] = '16.0' if");
    const reactNativePostInstallIndex = result.indexOf('react_native_post_install(installer)');

    expect(postInstallIndex).toBeGreaterThan(-1);
    expect(snippetIndex).toBeGreaterThan(postInstallIndex);
    expect(reactNativePostInstallIndex).toBeGreaterThan(snippetIndex);
  });

  it('is idempotent when applied twice', () => {
    const once = raisePodMinimum(PODFILE_WITH_POST_INSTALL, '16.0');
    const twice = raisePodMinimum(once, '16.0');

    expect(twice).toEqual(once);
  });

  it('throws when the post_install hook is missing', () => {
    expect(() => raisePodMinimum(PODFILE_WITHOUT_POST_INSTALL, '16.0')).toThrow(/post_install hook not found/);
  });
});
