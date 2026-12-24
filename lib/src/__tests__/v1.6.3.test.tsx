import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { applyMiddleware, compose, createStore, type StoreEnhancer } from 'redux';
import { describe, expect, it } from 'vitest';
import { applyLensEnhancer, useSmartSelector } from '../index';

interface S {
  a: number;
  b: number;
}
const reducer = (s: S = { a: 0, b: 0 }, action: { type: string }): S =>
  action.type === 'a' ? { ...s, a: s.a + 1 } : action.type === 'b' ? { ...s, b: s.b + 1 } : s;

/** Like Redux DevTools: serves an earlier state without running the reducer. */
function timeTravel() {
  const history: S[] = [];
  let shown: number | undefined;
  const listeners = new Set<() => void>();
  const enhancer = ((next: any) => (r: any, preloaded: any) => {
    const store = next(r, preloaded);
    history.push(store.getState());
    return {
      ...store,
      getState: () => history[shown ?? history.length - 1],
      subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
      dispatch: (action: any) => {
        store.dispatch(action);
        history.push(store.getState());
        shown = undefined;
        listeners.forEach((l) => l());
        return action;
      }
    };
  }) as StoreEnhancer;
  const jump = (index: number) => {
    shown = index;
    listeners.forEach((l) => l());
  };
  return { enhancer, jump };
}

describe('1.6.3: states served without running the reducer (DevTools time travel)', () => {
  it('versions follow a history that is recomputed from undefined (import, reset)', () => {
    let reduce!: (s: any, a: any) => S;
    let state: any;
    const capture = ((next: any) => (r: any, p: any) => {
      reduce = r;
      const store = next(r, p);
      state = store.getState();
      return { ...store, getState: () => state };
    }) as StoreEnhancer;
    const store: any = createStore(reducer as any, compose(applyLensEnhancer(), capture) as any);
    state = reduce(state, { type: 'a' });
    const before = store.__lens.sliceVersions.get('a');
    state = reduce(reduce(undefined, { type: '@@INIT' }), { type: 'b' });
    expect(store.getState()).toEqual({ a: 0, b: 1 });
    expect(store.__lens.sliceVersions.get('a')).toBeGreaterThan(before);
  });

  it.each([[undefined], [['a']]])('useSmartSelector follows, paths: %j', (paths) => {
    const { enhancer, jump } = timeTravel();
    const store = createStore(reducer as any, compose(applyMiddleware(), applyLensEnhancer({ paths }), enhancer) as any);
    let renders = 0;
    const View = () => {
      renders++;
      return (
        <p>
          {useSmartSelector((s: S) => s.a)}/{useSmartSelector((s: S) => s.b)}
        </p>
      );
    };
    render(
      <Provider store={store as any}>
        <View />
      </Provider>
    );
    const text = () => screen.getByRole('paragraph').textContent;
    act(() => void store.dispatch({ type: 'a' }));
    act(() => void store.dispatch({ type: 'a' }));
    expect(text()).toBe('2/0');
    act(() => jump(1));
    expect(text()).toBe('1/0');
    act(() => jump(0));
    expect(text()).toBe('0/0');
    // The next action continues from the newest state: `a` changes too, not only `b`
    act(() => void store.dispatch({ type: 'b' }));
    expect(text()).toBe('2/1');
    const before = renders;
    act(() => void store.dispatch({ type: 'noop' }));
    expect(renders).toBe(before);
  });
});
