import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { configureStore, createEntityAdapter, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { legacy_createStore as createStore } from 'redux';
import { Provider } from 'react-redux';
import {
  applyLensEnhancer,
  applyRTKLensEnhancer,
  createEntityLens,
  LensProvider,
  useLensConfig,
  useSmartSelector,
  createTypedSmartSelectorHook,
  createSmartSelector,
  dispatchTransition,
  logLastDirty,
  shallowEqual,
  LRU
} from '../index';

const userSlice = createSlice({
  name: 'user',
  initialState: { name: 'Alice', role: 'admin' },
  reducers: {
    setName(state, action: PayloadAction<string>) {
      state.name = action.payload;
    }
  }
});

const cartSlice = createSlice({
  name: 'cart',
  initialState: { items: ['book'], count: 1, optional: undefined as string | undefined },
  reducers: {
    increment(state) {
      state.count += 1;
    },
    setOptional(state, action: PayloadAction<string | undefined>) {
      state.optional = action.payload;
    }
  }
});

const itemsSlice = createSlice({
  name: 'items',
  initialState: { a: 'Alpha', b: 'Beta' } as Record<string, string>,
  reducers: {
    setItem(state, action: PayloadAction<{ id: string; value: string }>) {
      state[action.payload.id] = action.payload.value;
    }
  }
});

function createTestStore(withEnhancer = true) {
  return configureStore({
    reducer: {
      user: userSlice.reducer,
      cart: cartSlice.reducer,
      items: itemsSlice.reducer
    },
    ...(withEnhancer
      ? { enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer()) }
      : {})
  });
}

describe('react-lens-cache', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    process.env.NODE_ENV = 'test';
  });

  it('updates synchronously on the very first dispatch (reducer-wrapping fix)', () => {
    const store = createTestStore(true);
    function UserName() {
      const name = useSmartSelector((s: ReturnType<typeof store.getState>) => s.user.name, {
        slice: 'user'
      });
      return <span data-testid="name">{name}</span>;
    }

    render(
      <Provider store={store}>
        <UserName />
      </Provider>
    );

    expect(screen.getByTestId('name')).toHaveTextContent('Alice');

    act(() => {
      store.dispatch(userSlice.actions.setName('Bob'));
    });

    expect(screen.getByTestId('name')).toHaveTextContent('Bob');
  });

  it('prevents re-renders and selector recomputation on unrelated slice dispatches', () => {
    const store = createTestStore(true);
    let userRenders = 0;
    let userSelectorCalls = 0;

    function UserView() {
      userRenders++;
      const name = useSmartSelector(
        (s: ReturnType<typeof store.getState>) => {
          userSelectorCalls++;
          return s.user.name;
        },
        { slice: 'user' }
      );
      return <div data-testid="user">{name}</div>;
    }

    function CartView() {
      const count = useSmartSelector((s: ReturnType<typeof store.getState>) => s.cart.count, {
        slice: 'cart'
      });
      return <div data-testid="cart">{count}</div>;
    }

    render(
      <Provider store={store}>
        <UserView />
        <CartView />
      </Provider>
    );

    const initialRenders = userRenders;
    const initialSelectorCalls = userSelectorCalls;

    act(() => {
      store.dispatch(cartSlice.actions.increment());
      store.dispatch(cartSlice.actions.increment());
    });

    expect(screen.getByTestId('cart')).toHaveTextContent('3');
    expect(userRenders).toBe(initialRenders);
    expect(userSelectorCalls).toBe(initialSelectorCalls);
  });

  it('auto-tracks multiple slices in both dev and production mode', () => {
    process.env.NODE_ENV = 'production';
    const store = createTestStore(true);

    function Combined() {
      const summary = useSmartSelector(
        (s: ReturnType<typeof store.getState>) => `${s.user.name}:${s.cart.count}`
      );
      return <div data-testid="combined">{summary}</div>;
    }

    render(
      <Provider store={store}>
        <Combined />
      </Provider>
    );

    expect(screen.getByTestId('combined')).toHaveTextContent('Alice:1');

    act(() => {
      store.dispatch(cartSlice.actions.increment());
    });
    expect(screen.getByTestId('combined')).toHaveTextContent('Alice:2');

    act(() => {
      store.dispatch(userSlice.actions.setName('Eve'));
    });
    expect(screen.getByTestId('combined')).toHaveTextContent('Eve:2');
  });

  it('works cleanly on a plain Redux store without applyLensEnhancer (fallback mode)', () => {
    const store = createTestStore(false);
    function CartCount() {
      const count = useSmartSelector((s: ReturnType<typeof store.getState>) => s.cart.count);
      return <span data-testid="count">{count}</span>;
    }

    render(
      <Provider store={store}>
        <CartCount />
      </Provider>
    );

    expect(screen.getByTestId('count')).toHaveTextContent('1');
    act(() => {
      store.dispatch(cartSlice.actions.increment());
    });
    expect(screen.getByTestId('count')).toHaveTextContent('2');
  });

  it('updates prop-dependent inline selectors immediately when props change', () => {
    const store = createTestStore(true);
    type State = ReturnType<typeof store.getState>;

    function ItemViewer() {
      const [id, setId] = useState<'a' | 'b'>('a');
      const value = useSmartSelector((s: State) => s.items[id], { slice: 'items' });
      return (
        <div>
          <span data-testid="val">{value}</span>
          <button data-testid="switch" onClick={() => setId('b')}>
            Switch
          </button>
        </div>
      );
    }

    render(
      <Provider store={store}>
        <ItemViewer />
      </Provider>
    );

    expect(screen.getByTestId('val')).toHaveTextContent('Alpha');
    fireEvent.click(screen.getByTestId('switch'));
    expect(screen.getByTestId('val')).toHaveTextContent('Beta');
  });

  it('supports shallow equality, undefined values, and typed selector hook', () => {
    const store = createTestStore(true);
    type State = ReturnType<typeof store.getState>;
    const useTypedSmart = createTypedSmartSelectorHook<State>();

    let renders = 0;
    function Profile() {
      renders++;
      const view = useTypedSmart(
        (s) => ({ name: s.user.name, opt: s.cart.optional }),
        { slice: ['user', 'cart'], shallow: true }
      );
      return <span data-testid="opt">{view.opt ?? 'none'}</span>;
    }

    render(
      <Provider store={store}>
        <Profile />
      </Provider>
    );

    expect(screen.getByTestId('opt')).toHaveTextContent('none');
    const baseline = renders;

    // Setting same undefined value should not trigger extra render
    act(() => {
      store.dispatch(cartSlice.actions.setOptional(undefined));
    });
    expect(renders).toBe(baseline);

    act(() => {
      store.dispatch(cartSlice.actions.setOptional('present'));
    });
    expect(screen.getByTestId('opt')).toHaveTextContent('present');
  });

  it('supports replaceReducer in applyLensEnhancer', () => {
    const reducer1 = (state = { a: 1 }, action: any) =>
      action.type === 'INC' ? { a: state.a + 1 } : state;
    const reducer2 = (state = { a: 10 }, action: any) =>
      action.type === 'INC' ? { a: state.a + 10 } : state;

    const store = createStore(reducer1, applyLensEnhancer());
    store.dispatch({ type: 'INC' });
    expect(store.getState().a).toBe(2);

    store.replaceReducer(reducer2);
    store.dispatch({ type: 'INC' });
    expect(store.getState().a).toBe(12);
    expect((store as any).__lens.sliceVersions.get('a')).toBeGreaterThan(0);
  });

  it('createSmartSelector supports LRU eviction, circular args, undefined values, and stats', () => {
    let calls = 0;
    const selector = createSmartSelector(
      (obj: Record<string, any>, key: string) => {
        calls++;
        return obj[key];
      },
      { cacheSize: 2 }
    );

    const circular: any = { name: 'ok' };
    circular.self = circular;

    expect(selector(circular, 'name')).toBe('ok');
    expect(selector(circular, 'name')).toBe('ok');
    expect(calls).toBe(1);

    // Cached undefined value must be a cache hit
    expect(selector(circular, 'missing')).toBeUndefined();
    expect(selector(circular, 'missing')).toBeUndefined();
    expect(calls).toBe(2);
    expect(selector.cacheSize).toBe(2);
    expect(selector.getStats()).toEqual({ hits: 2, misses: 2, size: 2 });

    // Adding a 3rd distinct entry evicts LRU ('name')
    expect(selector({ x: 1 }, 'x')).toBe(1);
    expect(selector.cacheSize).toBe(2);

    selector.clearCache();
    expect(selector.cacheSize).toBe(0);
    expect(selector.getStats()).toEqual({ hits: 0, misses: 0, size: 0 });
  });

  it('supports LensProvider, dispatchTransition, logLastDirty, shallowEqual, and LRU', () => {
    const store = createTestStore(true);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    function ConfigReader() {
      const cfg = useLensConfig();
      return <span data-testid="cfg">{String(Boolean(cfg.dev?.log))}</span>;
    }

    render(
      <Provider store={store}>
        <LensProvider dev={{ log: true }}>
          <ConfigReader />
        </LensProvider>
      </Provider>
    );

    expect(screen.getByTestId('cfg')).toHaveTextContent('true');

    dispatchTransition(store.dispatch, () => {
      store.dispatch(userSlice.actions.setName('Charlie'));
    });
    logLastDirty(store as any, 'test');
    expect(logSpy).toHaveBeenCalledWith('[test] dirty slices:', ['user']);

    expect(shallowEqual({ a: 1 }, { a: 1 })).toBe(true);
    expect(shallowEqual({ a: 1 }, { a: 2 })).toBe(false);

    const lru = new LRU<string, number>(2);
    lru.set('a', 1);
    lru.set('b', 2);
    expect(lru.has('a')).toBe(true);
    lru.delete('a');
    expect(lru.size).toBe(1);

    const safeLru = new LRU<string, number>(Number.NaN);
    safeLru.set('k', 42);
    expect(safeLru.get('k')).toBe(42);
  });

  it('prevents cache key collisions with pipe-delimited string arguments in createSmartSelector', () => {
    let calls = 0;
    const combine = createSmartSelector((...parts: string[]) => {
      calls++;
      return parts.join('::');
    });

    expect(combine('a', 'b')).toBe('a::b');
    expect(combine('a|s1:b')).toBe('a|s1:b');
    expect(combine('a|b', 'c')).toBe('a|b::c');
    expect(combine('a', 'b|c')).toBe('a::b|c');
    expect(calls).toBe(4);
  });

  it('re-tracks accessed slices when explicit slice option is removed', () => {
    const store = createTestStore(true);
    type State = ReturnType<typeof store.getState>;

    function DynamicSlice() {
      const [explicit, setExplicit] = useState<string | undefined>('user');
      const val = useSmartSelector(
        (s: State) => `${s.user.name}:${s.cart.count}`,
        explicit ? { slice: explicit } : undefined
      );
      return (
        <div>
          <span data-testid="dyn">{val}</span>
          <button data-testid="auto" onClick={() => setExplicit(undefined)}>
            Auto
          </button>
        </div>
      );
    }

    render(
      <Provider store={store}>
        <DynamicSlice />
      </Provider>
    );

    expect(screen.getByTestId('dyn')).toHaveTextContent('Alice:1');
    fireEvent.click(screen.getByTestId('auto'));

    act(() => {
      store.dispatch(cartSlice.actions.increment());
    });
    expect(screen.getByTestId('dyn')).toHaveTextContent('Alice:2');
  });

  it('createEntityLens caches lookups and selectMany references across unrelated slice updates', () => {
    interface UserEntity {
      id: string;
      name: string;
      role: string;
    }

    const usersAdapter = createEntityAdapter<UserEntity>();
    let state = {
      users: usersAdapter.setAll(usersAdapter.getInitialState(), [
        { id: 'u1', name: 'Ada', role: 'admin' },
        { id: 'u2', name: 'Grace', role: 'staff' },
        { id: 'u3', name: 'Alan', role: 'member' }
      ]),
      auth: { token: 't1', tick: 0 }
    };

    let entityGets = 0;
    const trackedEntities = new Proxy(state.users.entities, {
      get(target, prop, receiver) {
        entityGets++;
        return Reflect.get(target, prop, receiver);
      }
    });
    state = {
      ...state,
      users: { ...state.users, entities: trackedEntities }
    };

    const usersLens = createEntityLens<typeof state, UserEntity, 'users'>('users', { maxSize: 2 });
    const selectU1 = usersLens.selectById('u1');
    const selectPair = usersLens.selectMany(['u1', 'u2']);

    expect(selectU1(state)?.name).toBe('Ada');
    expect(usersLens.selectIds(state)).toEqual(['u1', 'u2', 'u3']);
    expect(usersLens.selectTotal(state)).toBe(3);

    const many1 = selectPair(state);
    expect(many1.map((u) => u.name)).toEqual(['Ada', 'Grace']);
    const readsAfterWarm = entityGets;

    // Unrelated slice update must not re-read entities or break reference equality
    state = { ...state, auth: { token: 't2', tick: 1 } };
    expect(selectU1(state)?.name).toBe('Ada');
    expect(usersLens.selectById('u1')(state)?.name).toBe('Ada');
    expect(usersLens.selectIds(state)).toBe(state.users.ids);
    expect(usersLens.selectTotal(state)).toBe(3);

    const many2 = selectPair(state);
    const many3 = usersLens.selectMany(['u1', 'u2'])(state);
    expect(many2).toBe(many1);
    expect(many3).toBe(many1);
    expect(entityGets).toBe(readsAfterWarm);

    // Querying past maxSize=2 evicts LRU cleanly without failing
    expect(usersLens.selectById('u3')(state)?.name).toBe('Alan');
    expect(usersLens.selectById('missing')(state)).toBeUndefined();

    // Updating the entity slice invalidates that slice version cleanly
    state = {
      ...state,
      users: usersAdapter.updateOne(state.users, {
        id: 'u1',
        changes: { name: 'Ada Lovelace' }
      })
    };
    expect(selectU1(state)?.name).toBe('Ada Lovelace');
    const many4 = selectPair(state);
    expect(many4).not.toBe(many1);
    expect(many4.map((u) => u.name)).toEqual(['Ada Lovelace', 'Grace']);

    // Removing an entity updates total, ids, and filters missing IDs out of selectMany
    state = {
      ...state,
      users: usersAdapter.removeOne(state.users, 'u2')
    };
    expect(usersLens.selectTotal(state)).toBe(2);
    expect(usersLens.selectIds(state)).toEqual(['u1', 'u3']);
    expect(selectPair(state).map((u) => u.name)).toEqual(['Ada Lovelace']);
  });

  it('createEntityLens integrates with RTK store + useSmartSelector without unrelated re-renders', () => {
    interface Book {
      id: number;
      title: string;
    }

    const booksAdapter = createEntityAdapter<Book>();
    const booksSlice = createSlice({
      name: 'books',
      initialState: booksAdapter.setAll(booksAdapter.getInitialState(), [
        { id: 1, title: 'SICP' },
        { id: 2, title: 'TAOCP' }
      ]),
      reducers: {
        updateBook: booksAdapter.updateOne
      }
    });

    const store = configureStore({
      reducer: {
        books: booksSlice.reducer,
        cart: cartSlice.reducer
      },
      enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
    });

    type State = ReturnType<typeof store.getState>;
    const booksLens = createEntityLens<State, Book, 'books'>('books');

    let renders = 0;
    function BookSummary() {
      renders++;
      const selected = useSmartSelector(booksLens.selectMany([1, 2]));
      const total = useSmartSelector(booksLens.selectTotal, { slice: 'books' });
      return (
        <div data-testid="books">
          {total}:{selected.map((b) => b.title).join(',')}
        </div>
      );
    }

    render(
      <Provider store={store}>
        <BookSummary />
      </Provider>
    );

    expect(screen.getByTestId('books')).toHaveTextContent('2:SICP,TAOCP');
    const initialRenders = renders;

    act(() => {
      store.dispatch(cartSlice.actions.increment());
      store.dispatch(cartSlice.actions.increment());
    });
    expect(renders).toBe(initialRenders);

    act(() => {
      store.dispatch(booksSlice.actions.updateBook({ id: 1, changes: { title: 'SICP 2e' } }));
    });
    expect(screen.getByTestId('books')).toHaveTextContent('2:SICP 2e,TAOCP');
    expect(renders).toBeGreaterThan(initialRenders);
  });

  it('createEntityLens returns undefined for unknown IDs, preserves empty selectMany([]), and handles duplicate IDs', () => {
    interface UserEntity {
      id: string;
      name: string;
    }

    const usersAdapter = createEntityAdapter<UserEntity>();
    let state = {
      users: usersAdapter.setAll(usersAdapter.getInitialState(), [
        { id: 'u1', name: 'Ada' },
        { id: 'u2', name: 'Grace' }
      ]),
      auth: { tick: 0 }
    };

    const lens = createEntityLens<typeof state, UserEntity, 'users'>('users');
    const selectMissing = lens.selectById('unknown-id');
    const selectEmpty = lens.selectMany([]);
    const selectAllMissing = lens.selectMany(['missing-1', 'missing-2']);
    const selectDupes = lens.selectMany(['u1', 'missing-1', 'u1', 'u2']);

    expect(selectMissing(state)).toBeUndefined();
    expect(lens.selectById(999)(state)).toBeUndefined();

    const empty1 = selectEmpty(state);
    expect(empty1).toEqual([]);
    const allMissing1 = selectAllMissing(state);
    expect(allMissing1).toEqual([]);

    const dupes1 = selectDupes(state);
    expect(dupes1.map((u) => u.name)).toEqual(['Ada', 'Ada', 'Grace']);

    const uniquePair = lens.selectMany(['u1', 'u2'])(state);
    expect(dupes1).not.toBe(uniquePair);

    // Unrelated slice updates preserve undefined results and reference equality for empty/duplicate queries
    state = { ...state, auth: { tick: 1 } };
    expect(selectMissing(state)).toBeUndefined();
    expect(selectEmpty(state)).toBe(empty1);
    expect(lens.selectMany([])(state)).toBe(empty1);
    expect(selectAllMissing(state)).toBe(allMissing1);
    expect(selectDupes(state)).toBe(dupes1);

    // Entity slice change produces fresh array instances while preserving duplicate semantics
    state = {
      ...state,
      users: usersAdapter.updateOne(state.users, {
        id: 'u1',
        changes: { name: 'Ada Lovelace' }
      })
    };
    const emptyAfterUpdate = selectEmpty(state);
    expect(emptyAfterUpdate).toEqual([]);
    // 1.6: results whose items did not change keep their reference (more stable than 1.5).
    expect(emptyAfterUpdate).toBe(empty1);
    expect(selectDupes(state).map((u) => u.name)).toEqual([
      'Ada Lovelace',
      'Ada Lovelace',
      'Grace'
    ]);
  });

  it('createEntityLens is resilient to missing or uninitialized slices', () => {
    interface ItemEntity {
      id: string;
      label: string;
    }

    const itemsAdapter = createEntityAdapter<ItemEntity>();
    interface OptionalSliceState {
      items?: ReturnType<typeof itemsAdapter.getInitialState> | null;
      other: { count: number };
    }

    const lens = createEntityLens<OptionalSliceState, ItemEntity, 'items'>('items');
    const selectItem1 = lens.selectById('i1');
    const selectBatch = lens.selectMany(['i1', 'i2']);

    const undefinedRoot = undefined as unknown as OptionalSliceState;
    const nullRoot = null as unknown as OptionalSliceState;
    const missingSlice: OptionalSliceState = { other: { count: 0 } };
    const nullSlice: OptionalSliceState = { items: null, other: { count: 1 } };
    const uninitializedSlice: OptionalSliceState = {
      items: {} as unknown as ReturnType<typeof itemsAdapter.getInitialState>,
      other: { count: 2 }
    };

    for (const candidate of [
      undefinedRoot,
      nullRoot,
      missingSlice,
      nullSlice,
      uninitializedSlice
    ]) {
      expect(selectItem1(candidate)).toBeUndefined();
      expect(lens.selectIds(candidate)).toEqual([]);
      expect(lens.selectTotal(candidate)).toBe(0);
      expect(selectBatch(candidate)).toEqual([]);
    }

    expect(lens.selectIds(missingSlice)).toBe(lens.selectIds(nullSlice));

    // Populating the slice later resolves entities cleanly using the same selector instances
    const populated: OptionalSliceState = {
      items: itemsAdapter.setAll(itemsAdapter.getInitialState(), [
        { id: 'i1', label: 'One' },
        { id: 'i2', label: 'Two' }
      ]),
      other: { count: 3 }
    };

    expect(selectItem1(populated)).toEqual({ id: 'i1', label: 'One' });
    expect(lens.selectIds(populated)).toEqual(['i1', 'i2']);
    expect(lens.selectTotal(populated)).toBe(2);
    expect(selectBatch(populated)).toEqual([
      { id: 'i1', label: 'One' },
      { id: 'i2', label: 'Two' }
    ]);
  });

  it('createEntityLens keeps selectIds and selectTotal stable across unrelated slice updates', () => {
    interface TaskEntity {
      id: string;
      title: string;
    }

    const tasksAdapter = createEntityAdapter<TaskEntity>();
    const initialTasks = tasksAdapter.setAll(tasksAdapter.getInitialState(), [
      { id: 't1', title: 'Write tests' },
      { id: 't2', title: 'Verify build' }
    ]);

    let idsReads = 0;
    const rawIds = initialTasks.ids;
    const trackedTasks = {
      entities: initialTasks.entities,
      get ids() {
        idsReads++;
        return rawIds;
      }
    };

    let state = {
      tasks: trackedTasks,
      ui: { sidebarOpen: false }
    };

    const lens = createEntityLens<typeof state, TaskEntity, 'tasks'>('tasks');

    const ids1 = lens.selectIds(state);
    const total1 = lens.selectTotal(state);
    expect(ids1).toEqual(['t1', 't2']);
    expect(ids1).toBe(rawIds);
    expect(total1).toBe(2);
    const readsAfterWarm = idsReads;

    state = { ...state, ui: { sidebarOpen: true } };
    expect(lens.selectIds(state)).toBe(ids1);
    expect(lens.selectTotal(state)).toBe(2);

    state = { ...state, ui: { sidebarOpen: false } };
    expect(lens.selectIds(state)).toBe(ids1);
    expect(lens.selectTotal(state)).toBe(2);
    expect(idsReads).toBe(readsAfterWarm);

    // Updating the tasks slice creates a new cached slice entry and updates ids/total
    state = {
      ...state,
      tasks: tasksAdapter.addOne(initialTasks, { id: 't3', title: 'Commit cleanly' })
    };
    const idsAfterUpdate = lens.selectIds(state);
    expect(idsAfterUpdate).not.toBe(ids1);
    expect(idsAfterUpdate).toEqual(['t1', 't2', 't3']);
    expect(lens.selectTotal(state)).toBe(3);
  });
});
