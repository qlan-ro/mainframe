/** The faces of the bots this app has read on any worker, for a place that knows only a bot's ID. */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { faceFromId } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import type { BotDirectory, BotFace, ProjectBot } from '@qlan-ro/mainframe-types';
import { guardedStorage } from '@/lib/guarded-storage';

type Faces = Record<string, BotFace>;

/** Kept over a restart for a worker that is offline then. */
export const useKnownFaces = create<Faces>()(persist(() => ({}), { name: 'mf-bot-faces', storage: guardedStorage() }));

export function rememberFace<T extends Pick<ProjectBot, 'id' | 'face'>>(bot: T): T {
  if (useKnownFaces.getState()[bot.id] !== bot.face) useKnownFaces.setState({ [bot.id]: bot.face });
  return bot;
}

export function rememberFaces(directory: BotDirectory): BotDirectory {
  [...directory.bots, ...(directory.removed ?? [])].forEach(rememberFace);
  return directory;
}

const faceIn = (faces: Faces, id: string) => faces[id] ?? faceFromId(id);

export const useBotFace = (id: string) => useKnownFaces((faces) => faceIn(faces, id));

export function useFaceOf() {
  const faces = useKnownFaces();
  return (id: string) => faceIn(faces, id);
}
