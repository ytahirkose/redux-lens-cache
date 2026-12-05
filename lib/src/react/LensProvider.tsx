import React, { createContext, useContext, useMemo } from 'react';
import { ReactReduxContext, ReactReduxContextValue } from 'react-redux';

type Ctx = { dev?: { log?: boolean } };
const LensCtx = createContext<Ctx | null>(null);

export function LensProvider({ children, dev }: React.PropsWithChildren<Ctx>) {
  const rr = useContext(ReactReduxContext as React.Context<ReactReduxContextValue<any, any>>);
  if (!rr && typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
    console.warn('[react-lens-cache] ReactReduxContext not found. Wrap with <Provider store={...}>.');
  }
  const value = useMemo(() => ({ dev }), [dev]);
  return <LensCtx.Provider value={value}>{children}</LensCtx.Provider>;
}

export function useLensConfig() {
  return useContext(LensCtx) ?? {};
}
