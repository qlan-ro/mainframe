import { describe, it, expect } from 'vitest';
import { logLineColor } from '../ConsolePage';
import { MV_LIGHT } from '../../../theme/tokens';

const t = MV_LIGHT;
const base = { timestamp: 0 };

describe('logLineColor', () => {
  it('colors error-level lines red', () => {
    expect(logLineColor(t, { ...base, level: 'error', text: 'boom' })).toBe('#dc3545');
  });

  it('colors warn-level lines amber', () => {
    expect(logLineColor(t, { ...base, level: 'warn', text: 'careful' })).toBe('#ff9f0a');
  });

  it('colors shell prompt lines ($ ) as terminal foreground', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: '$ pnpm start' })).toBe('#e7e6e3');
  });

  it('colors shell prompt lines (> ) as comments', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: '> next dev' })).toBe('#7a7a82');
  });

  it('colors success checkmark lines green', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: '✓ compiled successfully' })).toBe('#30d158');
  });

  it('colors hot reload lines cyan', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: 'Hot reload complete' })).toBe('#5ac8fa');
  });

  it('colors indented lines as comments', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: '  nested detail' })).toBe('#7a7a82');
  });

  it('colors plain non-indented output lines as comments', () => {
    expect(logLineColor(t, { ...base, level: 'info', text: 'GET /api/health 200 3ms' })).toBe('#7a7a82');
  });
});
