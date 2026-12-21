import { LRU } from '../core/lru';

export type EntityId = string | number;

export interface EntitySliceState<TEntity, TId extends EntityId = EntityId> {
  ids: ReadonlyArray<TId>;
  entities: Record<TId, TEntity | undefined>;
}

export interface EntityLensOptions {
  /**
   * Maximum number of cached entries per cache (default: 500). Caches are kept per slice
   * *object* (a new cache starts whenever the slice reference changes): `selectById`
   * lookups, `selectMany` arrays and `selectWhere` results. The same bound also applies to
   * the memoized selector functions returned by `selectById(id)` / `selectMany(ids)`.
   */
  maxSize?: number;
}

export interface EntityLens<TState, TEntity> {
  /**
   * O(1) lookup by entity ID, memoized per slice object; unrelated slice changes hit the cache.
   * The returned selector is cached per `id`, so `selectById(id)` is referentially stable and
   * safe to call inline in render (e.g. `useSmartSelector(lens.selectById(id))`).
   */
  selectById: (id: EntityId) => (state: TState) => TEntity | undefined;
  /** Returns the cached ID array for the entity slice. */
  selectIds: (state: TState) => Array<EntityId>;
  /** Returns the cached entity count for the entity slice. */
  selectTotal: (state: TState) => number;
  /**
   * Returns a stable cached array reference while the slice object and requested IDs are unchanged.
   * The returned selector is cached per ID list (by value), so it is stable across renders.
   */
  selectMany: (ids: ReadonlyArray<EntityId>) => (state: TState) => TEntity[];
  /** Returns all entities in slice `ids` order, memoized per slice object. */
  selectAll: (state: TState) => TEntity[];
  /** Returns the entity dictionary (`entities`) for the slice. */
  selectEntities: (state: TState) => Record<EntityId, TEntity | undefined>;
  /**
   * Returns a memoized filtered entity list per slice object via WeakMap + cacheKey.
   * The result cache is keyed by `cacheKey` (or the predicate's identity when omitted);
   * the returned selector function itself is NOT cached, so hoist it (module scope or
   * `useMemo`) to avoid creating a new selector on every render.
   */
  selectWhere: (
    predicate: (entity: TEntity, id: EntityId) => boolean,
    cacheKey?: string
  ) => (state: TState) => TEntity[];
}

interface SliceCache<TEntity> {
  ids?: Array<EntityId>;
  total?: number;
  all?: TEntity[];
  entities?: Record<EntityId, TEntity | undefined>;
  byId: LRU<EntityId, TEntity | undefined>;
  many: LRU<string, TEntity[]>;
  where: LRU<string, TEntity[]>;
}

const hasOwn = Object.prototype.hasOwnProperty;
const EMPTY_IDS: Array<EntityId> = Object.freeze([]) as unknown as Array<EntityId>;
/** Shared, frozen empty result so selectors stay referentially stable when the slice is missing. */
const EMPTY_LIST: never[] = Object.freeze([]) as unknown as never[];
const EMPTY_ENTITIES_MAP: Record<EntityId, never> = Object.freeze({}) as Record<EntityId, never>;

function serializeEntityId(id: EntityId): string {
  return typeof id === 'number' ? `n:${id}` : `s${id.length}:${id}`;
}

function serializeIdList(ids: ReadonlyArray<EntityId>): string {
  if (ids.length === 0) return '';
  let key = serializeEntityId(ids[0]);
  for (let i = 1; i < ids.length; i++) {
    key += '|' + serializeEntityId(ids[i]);
  }
  return key;
}

/**
 * Creates WeakMap + LRU-cached selectors (memoized per slice object reference) for Redux Toolkit
 * `createEntityAdapter` normalized slices (`{ ids, entities }`).
 */
export function createEntityLens<
  TState,
  TEntity,
  K extends keyof TState = keyof TState
>(
  sliceKey: K,
  options: EntityLensOptions = {}
): EntityLens<TState, TEntity> {
  const maxSize = options.maxSize ?? 500;
  const sliceCaches = new WeakMap<object, SliceCache<TEntity>>();
  const predicateKeys = new WeakMap<object, string>();
  let predicateCounter = 0;

  function getSliceAndCache(
    state: TState
  ): { slice: EntitySliceState<TEntity>; cache: SliceCache<TEntity> } | undefined {
    if (!state || typeof state !== 'object') {
      return undefined;
    }
    if (!hasOwn.call(state, sliceKey)) {
      return undefined;
    }
    const rawSlice = (state as Record<keyof TState, unknown>)[sliceKey];
    if (!rawSlice || typeof rawSlice !== 'object') {
      return undefined;
    }
    const slice = rawSlice as unknown as EntitySliceState<TEntity>;
    let cache = sliceCaches.get(slice);
    if (!cache) {
      cache = {
        byId: new LRU<EntityId, TEntity | undefined>(maxSize),
        many: new LRU<string, TEntity[]>(maxSize),
        where: new LRU<string, TEntity[]>(maxSize)
      };
      sliceCaches.set(slice, cache);
    }
    return { slice, cache };
  }

  function resolveEntity(
    slice: EntitySliceState<TEntity>,
    cache: SliceCache<TEntity>,
    id: EntityId
  ): TEntity | undefined {
    if (cache.byId.has(id)) {
      return cache.byId.get(id);
    }
    const entity =
      slice.entities && typeof slice.entities === 'object' && hasOwn.call(slice.entities, id)
        ? slice.entities[id]
        : undefined;
    cache.byId.set(id, entity);
    return entity;
  }

  const byIdSelectors = new LRU<string, (state: TState) => TEntity | undefined>(maxSize);
  const manySelectors = new LRU<string, (state: TState) => TEntity[]>(maxSize);

  function selectById(id: EntityId): (state: TState) => TEntity | undefined {
    const key = serializeEntityId(id);
    let selector = byIdSelectors.get(key);
    if (!selector) {
      selector = createByIdSelector(id);
      byIdSelectors.set(key, selector);
    }
    return selector;
  }

  function createByIdSelector(id: EntityId): (state: TState) => TEntity | undefined {
    let hasLast = false;
    let lastSlice: EntitySliceState<TEntity> | undefined;
    let lastResult: TEntity | undefined;

    return (state: TState): TEntity | undefined => {
      const resolved = getSliceAndCache(state);
      if (!resolved) {
        return undefined;
      }
      if (hasLast && Object.is(resolved.slice, lastSlice)) {
        return lastResult;
      }
      const value = resolveEntity(resolved.slice, resolved.cache, id);
      hasLast = true;
      lastSlice = resolved.slice;
      lastResult = value;
      return value;
    };
  }

  function selectIds(state: TState): Array<EntityId> {
    const resolved = getSliceAndCache(state);
    if (!resolved) {
      return EMPTY_IDS;
    }
    if (resolved.cache.ids !== undefined) {
      return resolved.cache.ids;
    }
    const ids = Array.isArray(resolved.slice.ids)
      ? (resolved.slice.ids as Array<EntityId>)
      : EMPTY_IDS;
    resolved.cache.ids = ids;
    return ids;
  }

  function selectTotal(state: TState): number {
    const resolved = getSliceAndCache(state);
    if (!resolved) {
      return 0;
    }
    if (resolved.cache.total !== undefined) {
      return resolved.cache.total;
    }
    const total = Array.isArray(resolved.slice.ids) ? resolved.slice.ids.length : 0;
    resolved.cache.total = total;
    return total;
  }

  function selectMany(ids: ReadonlyArray<EntityId>): (state: TState) => TEntity[] {
    const requestedIds = Array.from(ids);
    const cacheKey = serializeIdList(requestedIds);
    let selector = manySelectors.get(cacheKey);
    if (!selector) {
      selector = createManySelector(requestedIds, cacheKey);
      manySelectors.set(cacheKey, selector);
    }
    return selector;
  }

  function createManySelector(
    requestedIds: ReadonlyArray<EntityId>,
    cacheKey: string
  ): (state: TState) => TEntity[] {
    let hasLast = false;
    let lastSlice: EntitySliceState<TEntity> | undefined;
    let lastResult: TEntity[] | undefined;

    return (state: TState): TEntity[] => {
      const resolved = getSliceAndCache(state);
      if (!resolved) {
        return EMPTY_LIST;
      }
      if (hasLast && Object.is(resolved.slice, lastSlice)) {
        return lastResult as TEntity[];
      }
      const cached = resolved.cache.many.get(cacheKey);
      if (cached !== undefined) {
        hasLast = true;
        lastSlice = resolved.slice;
        lastResult = cached;
        return cached;
      }
      const items: TEntity[] = [];
      for (let i = 0; i < requestedIds.length; i++) {
        const entity = resolveEntity(resolved.slice, resolved.cache, requestedIds[i]);
        if (entity !== undefined) {
          items.push(entity);
        }
      }
      resolved.cache.many.set(cacheKey, items);
      hasLast = true;
      lastSlice = resolved.slice;
      lastResult = items;
      return items;
    };
  }

  function selectAll(state: TState): TEntity[] {
    const resolved = getSliceAndCache(state);
    if (!resolved) {
      return EMPTY_LIST;
    }
    if (resolved.cache.all !== undefined) {
      return resolved.cache.all;
    }
    const ids = Array.isArray(resolved.slice.ids) ? resolved.slice.ids : EMPTY_IDS;
    const all: TEntity[] = [];
    for (let i = 0; i < ids.length; i++) {
      const entity = resolveEntity(resolved.slice, resolved.cache, ids[i]);
      if (entity !== undefined) {
        all.push(entity);
      }
    }
    resolved.cache.all = all;
    return all;
  }

  function selectEntities(state: TState): Record<EntityId, TEntity | undefined> {
    const resolved = getSliceAndCache(state);
    if (!resolved) {
      return EMPTY_ENTITIES_MAP;
    }
    if (resolved.cache.entities !== undefined) {
      return resolved.cache.entities;
    }
    const entities =
      resolved.slice.entities && typeof resolved.slice.entities === 'object'
        ? resolved.slice.entities
        : EMPTY_ENTITIES_MAP;
    resolved.cache.entities = entities;
    return entities;
  }

  function selectWhere(
    predicate: (entity: TEntity, id: EntityId) => boolean,
    cacheKey?: string
  ): (state: TState) => TEntity[] {
    let effectiveKey: string;
    if (cacheKey !== undefined) {
      effectiveKey = `k:${cacheKey}`;
    } else {
      let assigned = predicateKeys.get(predicate);
      if (assigned === undefined) {
        assigned = `p:${++predicateCounter}`;
        predicateKeys.set(predicate, assigned);
      }
      effectiveKey = assigned;
    }

    let hasLast = false;
    let lastSlice: EntitySliceState<TEntity> | undefined;
    let lastResult: TEntity[] | undefined;

    return (state: TState): TEntity[] => {
      const resolved = getSliceAndCache(state);
      if (!resolved) {
        return EMPTY_LIST;
      }
      if (hasLast && Object.is(resolved.slice, lastSlice)) {
        return lastResult as TEntity[];
      }
      const cached = resolved.cache.where.get(effectiveKey);
      if (cached !== undefined) {
        hasLast = true;
        lastSlice = resolved.slice;
        lastResult = cached;
        return cached;
      }
      const ids = Array.isArray(resolved.slice.ids) ? resolved.slice.ids : EMPTY_IDS;
      const filtered: TEntity[] = [];
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const entity = resolveEntity(resolved.slice, resolved.cache, id);
        if (entity !== undefined && predicate(entity, id)) {
          filtered.push(entity);
        }
      }
      resolved.cache.where.set(effectiveKey, filtered);
      hasLast = true;
      lastSlice = resolved.slice;
      lastResult = filtered;
      return filtered;
    };
  }

  return {
    selectById,
    selectIds,
    selectTotal,
    selectMany,
    selectAll,
    selectEntities,
    selectWhere
  };
}
