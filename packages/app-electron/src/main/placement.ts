/** Where the window was, in points, so that it comes back there. Free of Electron. */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const length = z.number().int().positive().max(100_000);
const position = z.number().int().min(-100_000).max(100_000);
const PlacementSchema = z.object({
  /** Its size when it is neither maximized nor in full screen. */
  normal: z.object({ x: position, y: position, width: length, height: length }),
  maximized: z.boolean(),
  fullscreen: z.boolean(),
});
export type Placement = z.infer<typeof PlacementSchema>;

function shared(a: Box, b: Box): number {
  const along = (start: number, size: number, other: number, otherSize: number) =>
    Math.max(0, Math.min(start + size, other + otherSize) - Math.max(start, other));
  return along(a.x, a.width, b.x, b.width) * along(a.y, a.height, b.y, b.height);
}

/** The saved box on the screen it was on, moved and shrunk to fit. Null when that screen is gone. */
export function fitted(saved: Box, screens: readonly Box[]): Box | null {
  const [screen] = [...screens].sort((a, b) => shared(saved, b) - shared(saved, a));
  if (!screen || !shared(saved, screen)) return null;
  const width = Math.min(saved.width, screen.width);
  const height = Math.min(saved.height, screen.height);
  const inside = (start: number, edge: number, last: number) => Math.max(edge, Math.min(start, last));
  return {
    x: inside(saved.x, screen.x, screen.x + screen.width - width),
    y: inside(saved.y, screen.y, screen.y + screen.height - height),
    width,
    height,
  };
}

export function readPlacement(file: string): Placement | null {
  try {
    return PlacementSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return null;
  }
}

export function savePlacement(file: string, placement: Placement): void {
  writeFileSync(`${file}.new`, JSON.stringify(placement));
  renameSync(`${file}.new`, file);
}
