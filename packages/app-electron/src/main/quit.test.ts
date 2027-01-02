import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { QuitWork } from '@qlan-ro/mainframe-types';
import { afterEach, expect, it, vi } from 'vitest';
import { takeArrival } from './handover';
import { quitting } from './quit';
import { quitWork } from './quit-work';

const WORK: QuitWork = { sessions: [{ title: 'Upgrade', project: 'atlas' }], automation: null };

function setUp(work: QuitWork | null, page: () => void = () => {}) {
  let time = 0;
  const end = vi.fn();
  const announce = vi.fn(page);
  const wait = async (ms: number) => void (time += ms);
  const quit = quitting({ work: async () => work, announce, end, wait, now: () => time });
  return { quit, end, announce, pass: (ms: number) => (time += ms) };
}

afterEach(() => void takeArrival('quit'));

it('asks when a quit would stop something, and stays open once the page has the question', async () => {
  const { quit, end, announce } = setUp(WORK, () => expect(takeArrival('quit')).toEqual(WORK));
  expect(quit.request()).toBe(false);
  expect(quit.request(), 'a second ⌘Q').toBe(false);
  await vi.waitFor(() => expect(announce).toHaveBeenCalledOnce());
  await new Promise((done) => setTimeout(done));
  expect(end).not.toHaveBeenCalled();
  quit.quitNow();
  expect(end).toHaveBeenCalledOnce();
  expect(quit.request()).toBe(true);
});

it.each([
  ['nothing would stop', null],
  ['the page does not take the question', WORK],
])('quits when %s', async (_when, work) => {
  const { quit, end } = setUp(work);
  expect(quit.request()).toBe(false);
  await vi.waitFor(() => expect(end).toHaveBeenCalledOnce());
  expect(quit.isEnding()).toBe(true);
});

it('asks nothing while the Mac goes down, and asks again when that was stopped', () => {
  const stopped = setUp(WORK);
  stopped.quit.macIsEnding();
  stopped.pass(61_000);
  expect(stopped.quit.request()).toBe(false);
  const going = setUp(WORK);
  going.quit.macIsEnding();
  going.pass(5000);
  expect(going.quit.request()).toBe(true);
});

let server: Server | undefined;
afterEach(() => void server?.close());

async function daemon(body: string): Promise<number> {
  server = createServer((_request, response) => response.end(body)).listen(0, '127.0.0.1');
  await new Promise((up) => server!.once('listening', up));
  return (server.address() as AddressInfo).port;
}

it.each([
  ['a session', { pid: 7, ...WORK }, 7, WORK],
  ['an automation', { pid: 7, sessions: [], automation: { name: 'Report', at: 1000 } }, 7, 'asks'],
  ['nothing', { pid: 7, sessions: [], automation: null }, 7, null],
  ['the work of another daemon', { pid: 7, ...WORK }, 8, null],
  ['no answer it knows', 'not an answer', 7, null],
])('finds %s', async (_what, body, owner, found) => {
  const port = await daemon(typeof body === 'string' ? body : JSON.stringify(body));
  const work = await quitWork(port, (pid) => pid === owner);
  if (found === 'asks') expect(work).not.toBeNull();
  else expect(work).toEqual(found);
});
