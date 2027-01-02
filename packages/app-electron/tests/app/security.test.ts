import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ElectronShell } from '@qlan-ro/mainframe-types';
import { fakeDaemon, freshProfile, remove, start, type Daemon, type Running } from './harness';

declare const mainframeShell: ElectronShell & Record<string, (...args: unknown[]) => Promise<unknown>>;

let daemon: Daemon;
let running: Running;
const profile = freshProfile();
const preview = () => `http://127.0.0.1:${daemon.port}/api/html-preview-document/x`;

beforeAll(async () => {
  daemon = await fakeDaemon();
  running = await start(profile, daemon.port);
  // Nothing may reach the browser of whoever runs the tests.
  await running.app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    shell.openExternal = async (address: string) => void opened.push(address);
  });
});
afterAll(async () => {
  await running?.app.close();
  daemon?.close();
  remove(profile);
});

const opened = () => running.app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened.splice(0));
const windows = () => running.app.evaluate(({ webContents }) => webContents.getAllWebContents().length);

async function addFrame(attributes: Record<string, string>) {
  await running.page.evaluate((given) => {
    const frame = document.createElement('iframe');
    for (const [name, value] of Object.entries({ id: 'probe', ...given })) frame.setAttribute(name, value);
    const loaded = new Promise((done) => frame.addEventListener('load', done, { once: true }));
    document.body.append(frame);
    return Promise.race([loaded, new Promise((done) => setTimeout(done, 1500))]);
  }, attributes);
}
afterEach(() => running.page.evaluate(() => document.getElementById('probe')?.remove()));

describe('the page', () => {
  it('has no Node and no way into the preload', async () => {
    const found = await running.page.evaluate(() => ({
      node: ['require', 'process', 'module', 'Buffer', 'global', 'electron'].filter((name) => name in window),
      calls: Object.keys(mainframeShell).sort(),
      replaced: Reflect.set(mainframeShell, 'openExternal', () => {}),
    }));
    expect(found.node).toEqual([]);
    expect(found.replaced).toBe(false);
    expect(found.calls).toEqual(
      ['appInfo', 'closeWindow', 'isInFront', 'log', 'on', 'openExternal', 'quitNow', 'setSidebarMaterial']
        .concat(['setWindowTheme', 'setZoom', 'takeArrival', 'takeLink'])
        .sort(),
    );
  });

  it('runs isolated and in the sandbox', async () => {
    const preferences = await running.app.evaluate(({ webContents }) =>
      (webContents.getAllWebContents()[0] as unknown as { getLastWebPreferences(): object }).getLastWebPreferences(),
    );
    expect(preferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
    });
  });

  it('gets nothing for a call with wrong arguments', async () => {
    const refusals = await running.page.evaluate(async () => {
      const shell = mainframeShell;
      const calls = [
        () => shell['setWindowTheme']!('purple'),
        () => shell['takeArrival']!('everything'),
        () => shell['setSidebarMaterial']!(316, false),
        () => shell['log']!({ level: 'loud', module: 'a', message: 'b' }),
        () => shell['appInfo']!('more'),
        () => shell['openExternal']!('file:///etc/passwd'),
        () => shell['openExternal']!('javascript:alert(1)'),
        async () => shell['on']!('secrets', () => {}),
      ];
      return Promise.all(
        calls.map((call) =>
          call().then(
            () => 'answered',
            (error: Error) => error.message,
          ),
        ),
      );
    });
    expect(refusals).toEqual([
      'Wrong arguments for window-theme',
      'Wrong arguments for take-arrival',
      'Wrong arguments for sidebar-material',
      'Wrong arguments for log',
      'Wrong arguments for app-info',
      'Mainframe does not open this kind of address',
      'Mainframe does not open this kind of address',
      'No such event',
    ]);
    expect(await opened()).toEqual([]);
  });

  it('may copy, and gets no other permission', async () => {
    const states = await running.page.evaluate(async () => {
      const state = (name: string) =>
        navigator.permissions.query({ name: name as PermissionName }).then(({ state }) => state);
      const refused = (asking: Promise<unknown>) =>
        asking.then(
          () => 'given',
          () => 'refused',
        );
      return {
        write: await state('clipboard-write'),
        read: await state('clipboard-read'),
        place: await state('geolocation'),
        microphone: await refused(navigator.mediaDevices.getUserMedia({ audio: true })),
        camera: await refused(navigator.mediaDevices.getUserMedia({ video: true })),
        screen: await refused(navigator.mediaDevices.getDisplayMedia()),
        banners: await Notification.requestPermission(),
      };
    });
    const no = { read: 'denied', place: 'denied', microphone: 'refused', camera: 'refused', screen: 'refused' };
    expect(states).toEqual({ write: 'granted', ...no, banners: 'denied' });
  });
});

describe('the address', () => {
  it('serves the app with its policy, and nothing outside its folder', async () => {
    const found = await running.page.evaluate(async () => {
      const get = async (path: string) => {
        const { status, headers } = await fetch(`tauri://localhost/${path}`);
        return { status, policy: headers.get('content-security-policy'), cache: headers.get('cache-control') };
      };
      return { page: await get('index.html'), outside: await get('..%2f..%2fpackage.json'), none: await get('no.js') };
    });
    expect(found.page).toMatchObject({ status: 200, cache: 'no-store' });
    expect(found.page.policy).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect([found.outside.status, found.none.status]).toEqual([404, 404]);
  });

  it('exists in the session of the window only', async () => {
    const answer = await running.app.evaluate(({ session }) =>
      session
        .fromPartition('another')
        .fetch('tauri://localhost/index.html')
        .then(
          ({ status }) => status,
          () => 'none',
        ),
    );
    expect(answer).toBe('none');
  });
});

describe('leaving', () => {
  const stays = async () => {
    await new Promise((done) => setTimeout(done, 300));
    expect(running.page.url()).toMatch(/^tauri:\/\/localhost\//);
    expect(await running.page.evaluate(() => 'mainframeShell' in window)).toBe(true);
  };

  it.each(['own', 'https://example.test/', 'file:///etc/hosts', 'data:text/html,x', 'tauri://other/index.html'])(
    'keeps the window away from %s',
    async (address) => {
      await running.page.evaluate((to) => void (location.href = to), address === 'own' ? preview() : address);
      await stays();
    },
  );

  it('opens no window', async () => {
    const before = await windows();
    const results = await running.page.evaluate((address) => {
      return [address, 'about:blank', 'tauri://localhost/index.html'].map((each) => window.open(each) === null);
    }, preview());
    expect(results).toEqual([true, true, true]);
    expect(await windows()).toBe(before);
    expect(await opened()).toEqual([]);
  });

  it('opens a link for a new window in the browser, and only the kinds Mainframe opens', async () => {
    await running.page.evaluate(() => {
      for (const href of [
        'https://example.test/docs',
        'mailto:a@example.test',
        'file:///etc/hosts',
        'smb://server/x',
      ]) {
        const link = Object.assign(document.createElement('a'), { href, target: '_blank' });
        document.body.append(link);
        link.click();
        link.remove();
      }
    });
    await expect.poll(opened).toEqual(['https://example.test/docs', 'mailto:a@example.test']);
    await stays();
  });

  it('downloads nothing', async () => {
    const ended = running.app.evaluate(
      ({ session }) =>
        new Promise((done) =>
          session.defaultSession.once('will-download', (event) => setTimeout(() => done(event.defaultPrevented))),
        ),
    );
    await running.page.evaluate(() => {
      const href = URL.createObjectURL(new Blob(['x']));
      Object.assign(document.createElement('a'), { href, download: 'x.txt' }).click();
    });
    expect(await ended).toBe(true);
  });
});

describe('a frame', () => {
  it('shows a preview of the daemon, without the bridge', async () => {
    await addFrame({ src: preview() });
    const frame = running.page.frames().find(({ parentFrame }) => parentFrame());
    expect(await frame?.textContent('#preview')).toBe('A preview');
    expect(
      await frame?.evaluate(() => ['mainframeShell', '__MAINFRAME_BOOT_PORT__'].filter((n) => n in window)),
    ).toEqual([]);
  });

  it('cannot take the window somewhere else', async () => {
    await addFrame({ src: preview() });
    const frame = running.page.frames().find(({ parentFrame }) => parentFrame());
    await frame?.evaluate(() => void (top!.location.href = 'https://example.test/')).catch(() => {});
    await new Promise((done) => setTimeout(done, 300));
    expect(running.page.url()).toMatch(/^tauri:/);
  });

  it('has no bridge when it is empty or written by the page', async () => {
    for (const attributes of [{}, { srcdoc: '<p>x</p>' }]) {
      await addFrame(attributes);
      const found = await running.page.evaluate(() => {
        const frame = document.getElementById('probe') as HTMLIFrameElement;
        return 'mainframeShell' in frame.contentWindow!;
      });
      expect(found).toBe(false);
      await running.page.evaluate(() => document.getElementById('probe')?.remove());
    }
  });

  it('never shows the app itself or a foreign page', async () => {
    for (const src of [
      'tauri://localhost/index.html',
      'https://example.test/',
      `http://127.0.0.1:${daemon.port}/other`,
    ]) {
      await addFrame({ src });
      const inside = running.page.frames().filter(({ parentFrame }) => parentFrame());
      expect(
        inside.map((frame) => frame.url()).filter((url) => url === src),
        src,
      ).toEqual([]);
      await running.page.evaluate(() => document.getElementById('probe')?.remove());
    }
  });

  it('is no webview', async () => {
    const before = await windows();
    await running.page.evaluate(() => {
      const view = Object.assign(document.createElement('webview'), { src: 'https://example.test/' });
      view.id = 'probe';
      document.body.append(view);
    });
    await new Promise((done) => setTimeout(done, 300));
    expect(await windows()).toBe(before);
  });
});

it('gives another window with the same preload no call', async () => {
  const answer = await running.app.evaluate(async ({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows()[0]!;
    const { preload } = (
      main.webContents as unknown as { getLastWebPreferences(): { preload: string } }
    ).getLastWebPreferences();
    const other = new BrowserWindow({ show: false, webPreferences: { preload } });
    await other.loadURL('tauri://localhost/index.html');
    const call = 'mainframeShell.appInfo().then(() => "answered", (error) => error.message)';
    const result = (await other.webContents.executeJavaScript(call)) as string;
    other.destroy();
    return result;
  });
  expect(answer).toMatch(/No handler registered/);
});
