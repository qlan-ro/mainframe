/**
 * store/workspace-slide.ts — whether the workspace panel is sliding in or out (W4).
 *
 * Transient; `SurfaceHost` is the only writer.
 */
import { create } from 'zustand';

export const useWorkspaceSlide = create<{ sliding: boolean }>(() => ({ sliding: false }));
