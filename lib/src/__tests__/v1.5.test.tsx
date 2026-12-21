import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { renderToString } from 'react-dom/server';
import { configureStore, createSlice } from '@reduxjs/toolkit';
import { Provider, type ReactReduxContextValue } from 'react-redux';
import {
  applyRTKLensEnhancer,
  createEntityLens,
  createProxySelector,
  createTypedSmartSelectorHook,
  useSmartSelector
} from '../index';
import { isDevEnv } from '../core/env';

const user = createSlice({
  name: 'user',
  initialState: { name: 'Ada' },
  reducers: { rename: (s, a: { payload: string }) => { s.name = a.payload; } }
});
const counter = createSlice({
  name: 'counter',
  initialState: { n: 0 },
  reducers: { inc: (s) => { s.n++; } }
});

function makeStore() {
  return configureStore({
    reducer: { user: user.reducer, counter: counter.reducer },
    enhancers: (g) => g().concat(applyRTKLensEnhancer())
  });
}
type RootState = ReturnType<ReturnType<typeof makeStore>['getState']>;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('v1.5 regression fixes', () => {
  it('`slice: []` falls back to auto-tracking instead of freezing the value forever', () => {
    const store = makeStore();
    function C() {
      const n = useSmartSelector((s: RootState) => s.counter.n, { slice: [] });
      return <span data-testid="n">{n}</span>;
    }
    render(<Provider store={store}><C /></Provider>);
    expect(screen.getByTestId('n')).toHaveTextContent('0');
    act(() => { store.dispatch(counter.actions.inc()); });
    expect(screen.getByTestId('n')).toHaveTextContent('1');
  });

  it('accepts readonly slice tuples (`as const`)', () => {
    const store = makeStore();
    const slices = ['user', 'counter'] as const;
    function C() {
      const v = useSmartSelector((s: RootState) => `${s.user.name}:${s.counter.n}`, { slice: slices });
      return <span data-testid="v">{v}</span>;
    }
    render(<Provider store={store}><C /></Provider>);
    act(() => { store.dispatch(counter.actions.inc()); });
    expect(screen.getByTestId('v')).toHaveTextContent('Ada:1');
  });

  it('createEntityLens returns referentially stable empty arrays for a missing slice', () => {
    const lens = createEntityLens<Record<string, unknown>, { id: string }, string>('missing');
    const state = {};
    const where = lens.selectWhere(() => true);
    const many = lens.selectMany(['a']);
    expect(lens.selectAll(state)).toBe(lens.selectAll(state));
    expect(many(state)).toBe(many({}));
    expect(where(state)).toBe(where({}));
    expect(Object.isFrozen(lens.selectAll(state))).toBe(true);
  });

  it('createProxySelector throws a descriptive TypeError when a selector mutates state', () => {
    const sort = createProxySelector((s: { items: number[] }) => s.items.sort());
    expect(() => sort({ items: [2, 1] })).toThrow(/read-only inside selectors/);
    const del = createProxySelector((s: { a?: number }) => delete s.a);
    expect(() => del({ a: 1 })).toThrow(TypeError);
  });

  it('isDevEnv follows NODE_ENV', () => {
    const prev = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      expect(isDevEnv()).toBe(false);
      process.env.NODE_ENV = 'development';
      expect(isDevEnv()).toBe(true);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
});

describe('v1.5 features', () => {
  it('sliceCheck warns once when the selector reads slices missing from `slice`', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = makeStore();
    function C() {
      const v = useSmartSelector((s: RootState) => `${s.user.name}:${s.counter.n}`, { slice: 'user' });
      return <span>{v}</span>;
    }
    render(<Provider store={store}><C /></Provider>);
    act(() => { store.dispatch(user.actions.rename('Grace')); });
    const lensWarnings = warn.mock.calls.filter((c) => String(c[0]).includes('useSmartSelector'));
    expect(lensWarnings).toHaveLength(1);
    expect(String(lensWarnings[0][0])).toContain('"counter"');
  });

  it('sliceCheck stays silent for correct hints and when disabled', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = makeStore();
    function Ok() {
      return <span>{useSmartSelector((s: RootState) => s.user.name, { slice: 'user' })}</span>;
    }
    function Off() {
      return <span>{useSmartSelector((s: RootState) => s.counter.n, { slice: 'user', sliceCheck: 'never' })}</span>;
    }
    render(<Provider store={store}><Ok /><Off /></Provider>);
    expect(warn).not.toHaveBeenCalled();
  });

  it('sliceCheck is skipped in production builds', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const store = makeStore();
      function C() {
        return <span>{useSmartSelector((s: RootState) => s.counter.n, { slice: 'user' })}</span>;
      }
      render(<Provider store={store}><C /></Provider>);
    } finally {
      process.env.NODE_ENV = prev;
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('useSmartSelector.withTypes<RootState>() returns a typed hook with type-checked slice keys', () => {
    const useApp = useSmartSelector.withTypes<RootState>();
    const useApp2 = createTypedSmartSelectorHook<RootState>();
    const store = makeStore();
    function C() {
      const a = useApp((s) => s.user.name, { slice: 'user' });
      const b = useApp2((s) => s.counter.n, { slice: ['counter'] });
      // @ts-expect-error -- 'nope' is not a top-level key of RootState
      useApp((s) => s.user.name, { slice: 'nope', sliceCheck: 'never' });
      return <span data-testid="t">{`${a}-${b}`}</span>;
    }
    render(<Provider store={store}><C /></Provider>);
    expect(screen.getByTestId('t')).toHaveTextContent('Ada-0');
  });

  it('supports a custom react-redux context', () => {
    const Ctx = React.createContext<ReactReduxContextValue<any, any> | null>(null);
    const store = makeStore();
    function C() {
      return <span data-testid="c">{useSmartSelector((s: RootState) => s.counter.n, { context: Ctx })}</span>;
    }
    render(<Provider store={store} context={Ctx}><C /></Provider>);
    act(() => { store.dispatch(counter.actions.inc()); });
    expect(screen.getByTestId('c')).toHaveTextContent('1');
  });

  it('throws a helpful error outside a Provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function C() {
      useSmartSelector((s: RootState) => s.counter.n);
      return null;
    }
    expect(() => render(<C />)).toThrow(/<Provider store=\{store\}>/);
  });

  it('renders on the server with renderToString (SSR)', () => {
    const store = makeStore();
    const selectName = createProxySelector((s: RootState) => s.user.name);
    function C() {
      const name = useSmartSelector(selectName, { slice: 'user' });
      const n = useSmartSelector((s: RootState) => s.counter.n);
      return <p>{`${name}/${n}`}</p>;
    }
    const html = renderToString(<Provider store={store}><C /></Provider>);
    expect(html).toContain('Ada/0');
  });
});

describe('GUIDE recipe: AI chat token streaming', () => {
  it('only the streaming bubble re-renders per token', () => {
    interface Message { id: string; role: 'user' | 'assistant'; text: string }
    const chat = createSlice({
      name: 'chat',
      initialState: { messages: [] as Message[], streamingBuffer: '', streaming: false },
      reducers: {
        tokenReceived: (s, a: { payload: string }) => { s.streamingBuffer += a.payload; },
        streamFinished: (s, a: { payload: string }) => {
          s.messages.push({ id: a.payload, role: 'assistant', text: s.streamingBuffer });
          s.streamingBuffer = '';
          s.streaming = false;
        }
      }
    });
    const store = configureStore({
      reducer: { chat: chat.reducer, user: user.reducer },
      enhancers: (g) => g().concat(applyRTKLensEnhancer())
    });
    type S = ReturnType<typeof store.getState>;
    const selectMessages = createProxySelector((s: S) => s.chat.messages, { memoize: 'weakmap' });
    let listRenders = 0;
    let bubbleRenders = 0;
    let userRenders = 0;
    function MessageList() {
      listRenders++;
      const messages = useSmartSelector(selectMessages, { slice: 'chat' });
      return <ul data-testid="list">{messages.map((m) => <li key={m.id}>{m.text}</li>)}</ul>;
    }
    function StreamingBubble() {
      bubbleRenders++;
      const text = useSmartSelector((s: S) => s.chat.streamingBuffer, { slice: 'chat' });
      return <p data-testid="bubble">{text}</p>;
    }
    function UserName() {
      userRenders++;
      return <span>{useSmartSelector((s: S) => s.user.name)}</span>;
    }
    render(<Provider store={store}><MessageList /><StreamingBubble /><UserName /></Provider>);
    for (const t of ['Hel', 'lo', ' wor', 'ld']) {
      act(() => { store.dispatch(chat.actions.tokenReceived(t)); });
    }
    expect(screen.getByTestId('bubble')).toHaveTextContent('Hello world');
    expect(listRenders).toBe(1);
    expect(userRenders).toBe(1);
    expect(bubbleRenders).toBe(5);
    act(() => { store.dispatch(chat.actions.streamFinished('m1')); });
    expect(screen.getByTestId('list')).toHaveTextContent('Hello world');
    expect(listRenders).toBe(2);
    expect(userRenders).toBe(1);
  });
});
