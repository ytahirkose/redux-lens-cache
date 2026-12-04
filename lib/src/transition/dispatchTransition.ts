import * as React from 'react';
import type { Action, Dispatch } from 'redux';

export function dispatchTransition<A extends Action = Action>(
  _dispatch: Dispatch<A>,
  fn: () => void
): void {
  const st = React.startTransition;
  if (typeof st === 'function') st(fn);
  else fn();
}
