/**
 * A dialog or page whose code stays out of the first chunk until it opens.
 *
 * `React.lazy` suspends for a moment even when the code is already there, and React
 * may then hold the content back for up to 300 ms. This renders loaded code at once,
 * so with `usePreload` in the host an open looks and moves focus as a static import does.
 */
import { createElement, useEffect, useState, type ComponentType } from 'react';
import { runAfterFirstPaint } from './after-first-paint';
import { mfToast } from './toast';
import { whenIdle } from './when-idle';

export interface OnOpen<P> {
  (props: P): React.ReactNode;
  /** Loads the code; a failed load can be tried again. */
  load: () => Promise<ComponentType<P>>;
  /** Whether it can be drawn now. Loads it when `wanted`, and calls `failed` when that didn't work. */
  useReady: (wanted: boolean, failed: () => void) => boolean;
}

/** `close` ends the request to open, so that a failed load can be asked for again. */
export function loadOnOpen<P extends object>(
  load: () => Promise<ComponentType<P>>,
  close: (props: P) => void,
): OnOpen<P> {
  let loaded: ComponentType<P> | undefined;
  let loading: Promise<ComponentType<P>> | undefined;
  const read = () =>
    (loading ??= load().then(
      (component) => (loaded = component),
      (error: unknown) => {
        loading = undefined;
        throw error;
      },
    ));

  function useLoaded(wanted: boolean, failed: () => void): ComponentType<P> | undefined {
    // `loaded` can be set between two renders, which the compiler doesn't expect.
    'use no memo';
    const [seen, setSeen] = useState(() => loaded);
    const component = seen ?? loaded;
    useEffect(() => {
      if (!wanted || component) return;
      let current = true;
      read().then(
        (next) => current && setSeen(() => next),
        (error: unknown) => {
          console.warn('[load-on-open] could not load', error);
          if (!current) return;
          mfToast.error('Couldn’t open this. Try again.');
          failed();
        },
      );
      return () => {
        current = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `failed` is new on every render
    }, [wanted, component]);
    return component;
  }

  function OnOpenComponent(props: P) {
    const Component = useLoaded(true, () => close(props));
    return Component ? createElement(Component, props) : null;
  }
  return Object.assign(OnOpenComponent, {
    load: read,
    useReady: (wanted: boolean, failed: () => void) => !!useLoaded(wanted, failed),
  });
}

/** Loads the code while nothing else is going on, after the first screen is drawn. */
export function usePreload(component: { load: () => Promise<unknown> }): void {
  useEffect(() => {
    let cancel = () => {};
    const stop = runAfterFirstPaint(() => {
      cancel = whenIdle(() => void component.load().catch(() => undefined));
    });
    return () => {
      stop();
      cancel();
    };
  }, [component]);
}
