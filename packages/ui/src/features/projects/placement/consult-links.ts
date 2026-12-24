/**
 * Consults a Home here sent to a specialist on another worker. Ids only, kept
 * on this device: the question and answer stay on the worker that ran it.
 */
import { create } from 'zustand';

const KEY = 'mf:remote-consults';
const LIMIT = 50;

/** A Home conversation: the worker it runs on, its project there and its chat. */
export interface HomeRef {
  workerId: string;
  projectId: string;
  chatId: string;
}

export interface ConsultLink {
  workerId: string;
  projectId: string;
  /** The Home on that worker the consult belongs to. */
  homeChatId: string;
  botId: string;
  chatId: string;
  /** For a build: the checkout it was sent against. */
  build?: BuildProvenance;
}

/** The exact checkout a build was sent against on its worker. */
export interface BuildProvenance {
  commit: string;
  branch: string | null;
  uncommitted: number;
  /** The asking Home's revision when it differed and the person chose this one. */
  instead?: string;
}

export const homeKey = ({ workerId, projectId, chatId }: HomeRef) => JSON.stringify([workerId, projectId, chatId]);

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object';
const isBuild = (v: unknown): v is BuildProvenance =>
  isRecord(v) &&
  isText(v.commit) &&
  (v.branch === null || isText(v.branch)) &&
  Number.isInteger(v.uncommitted) &&
  (v.instead === undefined || isText(v.instead));
const isLink = (v: unknown): v is ConsultLink =>
  isRecord(v) &&
  [v.workerId, v.projectId, v.homeChatId, v.botId, v.chatId].every(isText) &&
  (v.build === undefined || isBuild(v.build));

function read(): Record<string, ConsultLink[]> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!isRecord(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.filter(isLink)]] : [])),
    );
  } catch {
    return {};
  }
}

export const useConsultLinks = create<{ byHome: Record<string, ConsultLink[]> }>(() => ({ byHome: read() }));

export function linksOf(home: HomeRef): ConsultLink[] {
  return useConsultLinks.getState().byHome[homeKey(home)] ?? [];
}

export function addConsultLink(home: HomeRef, link: ConsultLink): void {
  const key = homeKey(home);
  useConsultLinks.setState(({ byHome }) => {
    const rest = (byHome[key] ?? []).filter((l) => l.workerId !== link.workerId || l.chatId !== link.chatId);
    return { byHome: { ...byHome, [key]: [link, ...rest].slice(0, LIMIT) } };
  });
  try {
    localStorage.setItem(KEY, JSON.stringify(useConsultLinks.getState().byHome));
  } catch {
    /* storage unavailable: the link lasts until the app restarts */
  }
}

/** The Home that asked for consult `chatId` on `workerId`, if one here did. */
export function askingHome(byHome: Record<string, ConsultLink[]>, workerId: string, chatId: string) {
  for (const [key, links] of Object.entries(byHome)) {
    if (!links.some((l) => l.workerId === workerId && l.chatId === chatId)) continue;
    const [homeWorker, projectId, homeChat] = JSON.parse(key) as string[];
    if ([homeWorker, projectId, homeChat].every(isText))
      return { workerId: homeWorker, projectId, chatId: homeChat } as HomeRef;
  }
}
