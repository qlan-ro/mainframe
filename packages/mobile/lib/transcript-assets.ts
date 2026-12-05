import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import type StaticServer from '@dr.pogodin/react-native-static-server';
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';
import { unzipSync } from 'fflate';

let assetServer: StaticServer | undefined;
let documentPromise: Promise<string> | undefined;

async function startAssetServer() {
  if (process.env.EXPO_PUBLIC_TRANSCRIPT_EMBED !== '1') throw new Error('Shared transcript is disabled');
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro resolves the optional generated manifest.
  const pin = require('../assets/transcript-embed.json') as { sha256: string };
  const { default: StaticServer } = await import('@dr.pogodin/react-native-static-server');

  const root = new Directory(Paths.cache, 'transcript-embed-' + pin.sha256);
  const complete = new File(root, '.verified');
  if (!complete.exists) {
    if (root.exists) root.delete();
    const archive = await readArchive();
    const hash = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, archive));
    const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (hex !== pin.sha256) throw new Error('Transcript bundle checksum mismatch');
    const entries = unzipSync(archive);
    root.create({ intermediates: true });
    try {
      for (const [path, bytes] of Object.entries(entries)) {
        const file = new File(root, path);
        file.parentDirectory.create({ intermediates: true, idempotent: true });
        file.write(bytes);
      }
      complete.create();
    } catch (error) {
      root.delete();
      throw error;
    }
  }

  for (const entry of Paths.cache.list()) {
    if (entry instanceof Directory && /^transcript-embed-[a-f0-9]{64}$/.test(entry.name) && entry.uri !== root.uri) {
      entry.delete();
    }
  }

  const fileDir = decodeURIComponent(new URL(root.uri).pathname);
  assetServer = new StaticServer({ fileDir, hostname: '127.0.0.1', port: 39827, stopInBackground: false });
  return new URL('/transcript.html', await assetServer.start()).href;
}

async function readArchive() {
  const { readFile } = await import('@dr.pogodin/react-native-fs');
  if (process.env.EXPO_PUBLIC_TRANSCRIPT_EMBED !== '1') throw new Error('Shared transcript is disabled');
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro requires a static asset reference.
  const archive = Asset.fromModule(require('../assets/transcript-embed.zip'));
  await archive.downloadAsync();
  if (!archive.localUri) throw new Error('Transcript bundle unavailable');

  // Expo FileSystem cannot read an embedded file from the iOS app bundle.
  const base64 = await readFile(archive.localUri, 'base64');
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

export function transcriptDocument() {
  documentPromise ??= startAssetServer().catch((error) => {
    documentPromise = undefined;
    throw error;
  });
  return documentPromise;
}

export function restartTranscriptServer() {
  const previous = documentPromise;
  if (!previous) return;
  documentPromise = previous
    .catch(() => undefined)
    .then(async () => {
      await assetServer?.stop().catch(() => undefined);
      return startAssetServer();
    })
    .catch((error) => {
      documentPromise = undefined;
      throw error;
    });
  void documentPromise.catch(() => undefined);
}
