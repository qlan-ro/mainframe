/** Cloud, worker gateways and older daemons accept the app's page only from this address. */
export const SCHEME = 'tauri';
const HOST = 'localhost';
export const APP_ORIGIN = `${SCHEME}://${HOST}`;

export function isAppAddress(address: string): boolean {
  const url = URL.parse(address);
  return url?.protocol === `${SCHEME}:` && url.host === HOST && !url.username && !url.password;
}
