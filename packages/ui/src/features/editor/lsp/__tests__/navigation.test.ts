import { describe, expect, it } from 'vitest';
import { createJumpHistory } from '../navigation';

describe('createJumpHistory', () => {
  it('walks back through every recorded hop, and a push after back drops forward history', () => {
    const h = createJumpHistory();
    const [a, b, c] = ['/a.ts', '/b.ts', '/c.ts'].map((path, i) => ({ path, line: i * 10, character: 0 }));
    h.push(a!);
    h.push(b!);
    h.push(c!);
    expect(h.cursor).toBe(2);
    expect(h.size).toBe(3);
    expect(h.back()).toEqual(b);
    expect(h.back()).toEqual(a);
    expect(h.back()).toBeNull();

    h.push({ path: '/d.ts', line: 3, character: 0 });
    expect(h.size).toBe(2);
    expect(h.forward()).toBeNull();
    expect(createJumpHistory().back()).toBeNull();
  });

  it('drops the oldest entry once the 100-entry cap is exceeded', () => {
    const h = createJumpHistory();
    for (let i = 0; i <= 100; i++) h.push({ path: `/f${i}.ts`, line: i, character: 0 });
    expect(h.size).toBe(100);
    expect(h.cursor).toBe(99);
    let oldest = null;
    for (let step = h.back(); step; step = h.back()) oldest = step;
    expect(oldest).toEqual({ path: '/f1.ts', line: 1, character: 0 });
  });
});
