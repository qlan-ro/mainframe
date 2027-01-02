// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// The keyboard only exists on a device, so this holds the native source the iPhone build compiles.
const wrapper = readFileSync(
  path.join(path.dirname(require.resolve('expo-paste-input/package.json')), 'ios/ExpoPasteInputView.swift'),
  'utf8',
);

describe('message box punctuation on iPhone', () => {
  it.each(['smartQuotesType', 'smartDashesType'])('turns %s off, so commands arrive as typed', (trait) => {
    expect(wrapper).toContain(`textView.${trait} = .no`);
  });
});
