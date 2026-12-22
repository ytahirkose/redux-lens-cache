import * as React from 'react';
import type { Action, Dispatch } from 'redux';

/**
 * Work to run inside a transition:
 * - a callback, which receives the `dispatch` passed to `dispatchTransition`
 *   (zero-argument callbacks from 1.x keep working unchanged), or
 * - a plain action object, or an array of plain actions, dispatched in order.
 *
 * To dispatch a thunk, use the callback form: `dispatchTransition(dispatch, (d) => d(myThunk()))`.
 */
export type TransitionWork<A extends Action = Action> =
  | ((dispatch: Dispatch<A>) => void)
  | A
  | ReadonlyArray<A>;

/**
 * Runs `work` inside React's `startTransition` (falls back to a synchronous call when
 * `startTransition` is unavailable).
 *
 * Important: React renders updates of external stores read through `useSyncExternalStore`
 * (react-redux `useSelector` and `useSmartSelector`) as blocking, even inside a transition.
 * So this does **not** make Redux-driven re-renders interruptible. What it does: groups the
 * dispatches into one `startTransition` call, and any React state updates (`useState`,
 * `useReducer`) made in the same callback are treated as non-urgent transition updates.
 *
 * @example
 * dispatchTransition(dispatch, (d) => {
 *   d(setQuery(next));
 *   setTab('results'); // local state update: non-urgent
 * });
 */
export function dispatchTransition<A extends Action = Action>(
  dispatch: Dispatch<A>,
  work: TransitionWork<A>
): void {
  const run = (): void => {
    if (typeof work === 'function') {
      (work as (dispatch: Dispatch<A>) => void)(dispatch);
    } else if (Array.isArray(work)) {
      for (const action of work as ReadonlyArray<A>) dispatch(action);
    } else {
      dispatch(work as A);
    }
  };
  const st = React.startTransition;
  if (typeof st === 'function') st(run);
  else run();
}
