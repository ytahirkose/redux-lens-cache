import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { configureStore, createEntityAdapter, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import {
  applyRTKLensEnhancer,
  createEntityLens,
  useSmartSelector,
  createSmartSelector,
  LRU
} from '../index';

describe('react-lens-cache v1.2 features and fixes', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('useSmartSelector dynamic conditional slice tracking', () => {
    it('discovers newly accessed conditional slices on cache miss and avoids render-time double evaluation', () => {
      const authSlice = createSlice({
        name: 'auth',
        initialState: { loggedIn: false },
        reducers: {
          setLoggedIn(state, action: PayloadAction<boolean>) {
            state.loggedIn = action.payload;
          }
        }
      });

      const profileSlice = createSlice({
        name: 'profile',
        initialState: { name: 'Alice', role: 'guest' },
        reducers: {
          setName(state, action: PayloadAction<string>) {
            state.name = action.payload;
          },
          setRole(state, action: PayloadAction<string>) {
            state.role = action.payload;
          }
        }
      });

      const counterSlice = createSlice({
        name: 'counter',
        initialState: { value: 0 },
        reducers: {
          inc(state) {
            state.value += 1;
          }
        }
      });

      const store = configureStore({
        reducer: {
          auth: authSlice.reducer,
          profile: profileSlice.reducer,
          counter: counterSlice.reducer
        },
        enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
      });

      type State = ReturnType<typeof store.getState>;
      let selectorCalls = 0;

      function Greeting() {
        const label = useSmartSelector((s: State) => {
          selectorCalls++;
          return s.auth.loggedIn ? s.profile.name : 'Guest';
        });
        return <span data-testid="label">{label}</span>;
      }

      render(
        <Provider store={store}>
          <Greeting />
        </Provider>
      );

      expect(screen.getByTestId('label')).toHaveTextContent('Guest');
      // Evaluated ONCE via evaluateAndTrackSlices on initial snapshot (no redundant render-time call)
      expect(selectorCalls).toBe(1);

      // Unrelated slice dispatch hits O(1) cache without recomputation
      act(() => {
        store.dispatch(counterSlice.actions.inc());
        store.dispatch(counterSlice.actions.inc());
      });
      expect(selectorCalls).toBe(1);

      // Auth flips to true -> selector runs, discovers `profile`, returns 'Alice'
      act(() => {
        store.dispatch(authSlice.actions.setLoggedIn(true));
      });
      expect(screen.getByTestId('label')).toHaveTextContent('Alice');
      const callsAfterLogin = selectorCalls;

      // Profile updates WITHOUT touching auth -> must NOT serve stale 'Alice'
      act(() => {
        store.dispatch(profileSlice.actions.setName('Bob'));
      });
      expect(screen.getByTestId('label')).toHaveTextContent('Bob');
      expect(selectorCalls).toBeGreaterThan(callsAfterLogin);
    });

    it('tracks newly discovered slice even when equality matches across branch change, and handles explicit slice switch', () => {
      const authSlice = createSlice({
        name: 'auth',
        initialState: { loggedIn: false },
        reducers: {
          login(state) {
            state.loggedIn = true;
          }
        }
      });

      const profileSlice = createSlice({
        name: 'profile',
        initialState: { role: 'guest' },
        reducers: {
          setRole(state, action: PayloadAction<string>) {
            state.role = action.payload;
          }
        }
      });

      const store = configureStore({
        reducer: {
          auth: authSlice.reducer,
          profile: profileSlice.reducer
        },
        enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
      });

      type State = ReturnType<typeof store.getState>;

      function RoleView() {
        const role = useSmartSelector((s: State) => (s.auth.loggedIn ? s.profile.role : 'guest'));
        return <span data-testid="role">{role}</span>;
      }

      function ExplicitSwitchView() {
        const [sliceHint, setSliceHint] = useState<'auth' | 'profile'>('auth');
        const text = useSmartSelector(
          (s: State) => (sliceHint === 'auth' ? String(s.auth.loggedIn) : s.profile.role),
          { slice: sliceHint }
        );
        return (
          <div>
            <span data-testid="explicit">{text}</span>
            <button data-testid="switch" onClick={() => setSliceHint('profile')}>
              Switch
            </button>
          </div>
        );
      }

      render(
        <Provider store={store}>
          <RoleView />
          <ExplicitSwitchView />
        </Provider>
      );

      expect(screen.getByTestId('role')).toHaveTextContent('guest');
      expect(screen.getByTestId('explicit')).toHaveTextContent('false');

      // Login sets loggedIn=true, profile.role is still 'guest' (same value!)
      act(() => {
        store.dispatch(authSlice.actions.login());
      });
      expect(screen.getByTestId('role')).toHaveTextContent('guest');

      // Now changing profile.role MUST invalidate and update RoleView to 'admin'
      act(() => {
        store.dispatch(profileSlice.actions.setRole('admin'));
      });
      expect(screen.getByTestId('role')).toHaveTextContent('admin');

      // Switching explicit slice hint updates immediately even when slice version happens to match
      fireEvent.click(screen.getByTestId('switch'));
      expect(screen.getByTestId('explicit')).toHaveTextContent('admin');
    });
  });

  describe('LRU and createSmartSelector TTL / onEvict / has / invalidate', () => {
    it('LRU invokes onEvict on capacity eviction only', () => {
      const evicted: Array<[string, number]> = [];
      const lru = new LRU<string, number>(2, (k, v) => evicted.push([k, v]));

      lru.set('a', 1);
      lru.set('b', 2);
      lru.get('a'); // promote 'a'
      lru.set('c', 3); // evicts 'b'

      expect(evicted).toEqual([['b', 2]]);
      expect(lru.size).toBe(2);

      lru.delete('a');
      lru.clear();
      expect(evicted).toEqual([['b', 2]]);
    });

    it('createSmartSelector supports ttl, onEvict, has(), and invalidate()', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

      const evicted: Array<[string, number]> = [];
      let computeCount = 0;

      const selectSquare = createSmartSelector(
        (n: number) => {
          computeCount++;
          return n * n;
        },
        {
          cacheSize: 2,
          ttl: 500,
          key: (n: number) => `k:${n}`,
          onEvict: (k, v) => evicted.push([k, v])
        }
      );

      expect(selectSquare.has(2)).toBe(false);
      expect(selectSquare(2)).toBe(4);
      expect(selectSquare.has(2)).toBe(true);
      expect(selectSquare(2)).toBe(4);
      expect(computeCount).toBe(1);
      expect(selectSquare.getStats()).toEqual({ hits: 1, misses: 1, size: 1 });

      // Exceed capacity (cacheSize: 2) -> evicts k:2
      expect(selectSquare(3)).toBe(9);
      expect(selectSquare(4)).toBe(16);
      expect(evicted).toEqual([['k:2', 4]]);
      expect(selectSquare.has(2)).toBe(false);
      expect(selectSquare.has(3)).toBe(true);

      // Explicit invalidate
      expect(selectSquare.invalidate(3)).toBe(true);
      expect(selectSquare.invalidate(3)).toBe(false);
      expect(selectSquare.has(3)).toBe(false);

      // TTL expiration
      vi.advanceTimersByTime(500);
      expect(selectSquare.has(4)).toBe(false);
      expect(selectSquare(4)).toBe(16);
      expect(computeCount).toBe(4);
    });
  });

  describe('createEntityLens selectAll, selectEntities, and selectWhere', () => {
    it('returns memoized selectAll, selectEntities, and selectWhere across unrelated slice updates', () => {
      interface Task {
        id: string;
        title: string;
        done: boolean;
      }

      const tasksAdapter = createEntityAdapter<Task>();
      let state = {
        tasks: tasksAdapter.setAll(tasksAdapter.getInitialState(), [
          { id: 't1', title: 'Spec', done: true },
          { id: 't2', title: 'Code', done: false },
          { id: 't3', title: 'Test', done: true }
        ]),
        ui: { theme: 'light' }
      };

      const lens = createEntityLens<typeof state, Task, 'tasks'>('tasks');
      const selectDone = lens.selectWhere((t) => t.done, 'done');
      const selectPending = lens.selectWhere((t) => !t.done);

      const all1 = lens.selectAll(state);
      const entities1 = lens.selectEntities(state);
      const done1 = selectDone(state);
      const pending1 = selectPending(state);

      expect(all1.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
      expect(entities1).toBe(state.tasks.entities);
      expect(done1.map((t) => t.id)).toEqual(['t1', 't3']);
      expect(pending1.map((t) => t.id)).toEqual(['t2']);

      // Unrelated slice update preserves exact object/array references
      state = { ...state, ui: { theme: 'dark' } };
      expect(lens.selectAll(state)).toBe(all1);
      expect(lens.selectEntities(state)).toBe(entities1);
      expect(selectDone(state)).toBe(done1);
      expect(lens.selectWhere((t) => t.done, 'done')(state)).toBe(done1);
      expect(selectPending(state)).toBe(pending1);

      // Updating the tasks slice invalidates and recomputes cleanly
      state = {
        ...state,
        tasks: tasksAdapter.updateOne(state.tasks, {
          id: 't2',
          changes: { done: true }
        })
      };

      const all2 = lens.selectAll(state);
      const done2 = selectDone(state);
      const pending2 = selectPending(state);

      expect(all2).not.toBe(all1);
      expect(lens.selectEntities(state)).toBe(state.tasks.entities);
      expect(done2.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
      expect(pending2).toEqual([]);

      // Missing/uninitialized state safety
      const emptyState = {} as typeof state;
      expect(lens.selectAll(emptyState)).toEqual([]);
      expect(lens.selectEntities(emptyState)).toEqual({});
      expect(selectDone(emptyState)).toEqual([]);
    });
  });
});
