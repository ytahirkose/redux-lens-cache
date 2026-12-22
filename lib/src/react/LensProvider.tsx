import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { ReactReduxContext, ReactReduxContextValue } from 'react-redux';
import type { StoreWithLens } from '../core/types';
import { logLastDirty } from '../devtools/log';
import { isDevEnv } from '../core/env';
import { TROUBLESHOOTING_URL } from '../core/docs';

export interface LensConfig {
  dev?: {
    /**
     * When true, logs the top-level slices dirtied by every dispatch that changed state
     * (via `logLastDirty`) to the console. Requires `applyLensEnhancer` on the store.
     * Opt-in and independent of NODE_ENV — keep it off in production builds.
     */
    log?: boolean;
    /** Console label used for dev logging (default `'lens'`). */
    label?: string;
  };
}

export type LensProviderProps = React.PropsWithChildren<LensConfig>;

const LensCtx = createContext<LensConfig | null>(null);

/**
 * Optional provider for dev tooling. With `dev={{ log: true }}` it logs the top-level slices
 * dirtied by every state-changing dispatch (requires `applyLensEnhancer`). Render it inside the
 * react-redux `<Provider>`.
 *
 * @example
 * <Provider store={store}>
 *   <LensProvider dev={{ log: import.meta.env.DEV, label: 'app' }}>
 *     <App />
 *   </LensProvider>
 * </Provider>
 */
export function LensProvider({ children, dev }: LensProviderProps) {
  const rr = useContext(ReactReduxContext as React.Context<ReactReduxContextValue<any, any> | null>);
  if (!rr && isDevEnv()) {
    console.warn(
      `[react-lens-cache] ReactReduxContext not found. Wrap with <Provider store={...}>. See ${TROUBLESHOOTING_URL}`
    );
  }
  const store = rr?.store as StoreWithLens | undefined;
  const log = dev?.log === true;
  const label = dev?.label ?? 'lens';

  useEffect(() => {
    if (!log || !store) return;
    if (!store.__lens) {
      console.warn(
        `[react-lens-cache] dev.log is enabled but the store has no applyLensEnhancer(). See ${TROUBLESHOOTING_URL}`
      );
      return;
    }
    return store.subscribe(() => {
      if (store.__lens && store.__lens.lastDirty.size > 0) logLastDirty(store, label);
    });
  }, [log, label, store]);

  const hasDev = dev !== undefined;
  const value = useMemo<LensConfig>(
    () => ({ dev: hasDev ? { log, label } : undefined }),
    [hasDev, log, label]
  );
  return <LensCtx.Provider value={value}>{children}</LensCtx.Provider>;
}

/** Returns the nearest `LensProvider` configuration (`{}` when there is none). */
export function useLensConfig(): LensConfig {
  return useContext(LensCtx) ?? {};
}
