/** The app's own storage, in memory: enough of expo-file-system for what is kept between runs of the app. */
export const files = new Map<string, string>();
export const Paths = { document: 'file:///documents', cache: 'file:///cache' };

const join = (parts: (string | { uri: string })[]) =>
  parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');

export class File {
  readonly uri: string;
  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(parts);
  }
  get name() {
    return this.uri.slice(this.uri.lastIndexOf('/') + 1);
  }
  private read() {
    const data = files.get(this.uri);
    if (data === undefined) throw new Error(`No file ${this.uri}`);
    return data;
  }
  writeSync(data: string) {
    files.set(this.uri, data);
  }
  base64Sync() {
    return this.read();
  }
  delete() {
    this.read();
    files.delete(this.uri);
  }
}

export class Directory {
  readonly uri: string;
  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(parts);
  }
  readonly exists = true;
  create() {}
  list() {
    return [...files.keys()].filter((uri) => uri.startsWith(`${this.uri}/`)).map((uri) => new File(uri));
  }
}
