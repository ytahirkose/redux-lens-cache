import * as React from 'react';
import type { AnyAction, Dispatch } from 'redux';

export function dispatchTransition(dispatch: Dispatch<AnyAction>, fn: () => void) {
  const st = (React as any).startTransition as undefined | ((cb: () => void) => void);
  if (typeof st === 'function') st(fn);
  else fn();
  // inner fn performs dispatches; this is just ergonomics
}
