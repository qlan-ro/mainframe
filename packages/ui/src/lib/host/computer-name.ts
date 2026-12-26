import { useEffect, useState } from 'react';
import { getHost } from '@/lib/host';

const UNKNOWN = 'This Mac';

/** What a worker shows for this computer in its list of paired devices. */
export async function thisComputer() {
  try {
    return (await getHost().app.getInfo()).computerName || UNKNOWN;
  } catch (error) {
    console.warn('[host] could not read the name of this computer', error);
    return UNKNOWN;
  }
}

export function useThisComputer() {
  const [name, setName] = useState(UNKNOWN);
  useEffect(() => {
    let mounted = true;
    void thisComputer().then((found) => mounted && setName(found));
    return () => void (mounted = false);
  }, []);
  return name;
}
