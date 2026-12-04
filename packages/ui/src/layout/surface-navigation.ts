import type { SurfaceId } from '@/store/layout';

export const surfaceNavigation: { pending: SurfaceId | null; hidden: SurfaceId | null } = {
  pending: null,
  hidden: null,
};
