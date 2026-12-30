import { parkPointer, seedWorkbench, stubUsage } from './seed.mts';
import type { CaptureArea, CaptureContext } from './types.mts';

export function addStaticState(
  area: CaptureArea,
  file: string,
  title: string,
  setup: (ctx: CaptureContext) => Promise<void>,
) {
  area.boards.push({ file, title, width: 1440, bare: true });
  area.groups.push({
    board: file,
    before: stubUsage,
    seed: async (ctx) => {
      const seeded = await seedWorkbench(ctx.page);
      ctx.vars.atlas = seeded.atlas;
      ctx.vars.ledger = seeded.ledger;
      await setup(ctx);
      await parkPointer(ctx.page);
    },
    states: [{ id: 'window' }],
  });
}
