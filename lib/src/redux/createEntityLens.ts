import { LRU } from '../core/lru';

export type EntityId = string | number;

export interface EntitySliceState<TEntity, TId extends EntityId = EntityId> {
  ids: ReadonlyArray<TId>;
  entities: Record<TId, TEntity | undefined>;
}

export interface EntityLensOptions {
  /**
   * Maximum number of entries per bounded cache (default: `500`): the memoized selector
   * functions returned by `selectById(id)` / `selectMany(ids)`, and the `selectMany` /
   * `selectWhere` result caches kept per `entities` object.
   */
  maxSize?: number;
}

export interface EntityLens<TState, TEntity> {
  /**
   * O(1) lookup by entity ID. Results are memoized on the slice's `entities` object, so changes
   * to other slices, or to non-entity fields of this slice (e.g. `status`), return the cached
   * value. The returned selector is cached per `id`, so `selectById(id)` is referentially stable
   * and safe to call inline in render (e.g. `useSmartSelector(lens.selectById(id))`).
   */
  selectById: (id: EntityId) => (state: TState) => TEntity | undefined;
  /** Returns the slice's `ids` array (a shared frozen empty array when the slice is missing). */
  selectIds: (state: TState) => Array<EntityId>;
  /** Returns the number of IDs in the slice (`0` when the slice is missing). */
  selectTotal: (state: TState) => number;
  /**
   * Returns the entities for `ids` (missing IDs are skipped). The array reference is kept while
   * the selected entities are unchanged, even if other entities or non-entity slice fields
   * change. The returned selector is cached per ID list (by value), so it is stable across renders.
   */
  selectMany: (ids: ReadonlyArray<EntityId>) => (state: TState) => TEntity[];
  /**
   * Returns all entities in `ids` order, memoized on the `ids` and `entities` references
   * (non-entity slice fields such as `status` do not create a new array).
   */
  selectAll: (state: TState) => TEntity[];
  /** Returns the entity dictionary (`entities`) for the slice. */
  selectEntities: (state: TState) => Record<EntityId, TEntity | undefined>;
  /**
   * Returns the entities matching `predicate`, in `ids` order. Results are cached per `entities`
   * object under `cacheKey` (or the predicate's identity when omitted), and the array reference
   * is kept while the matching entities are unchanged. Use a distinct `cacheKey` for each
   * distinct predicate. The returned selector function itself is NOT cached, so hoist it
   * (module scope or `useMemo`) to avoid creating a new selector on every render.
   */
  selectWhere: (
    predicate: (entity: TEntity, id: EntityId) => boolean,
    cacheKey?: string
  ) => (state: TState) => TEntity[];
}

/** Infers the entity type of an RTK `EntityState`-shaped slice (`{ ids, entities }`). */
export type EntityOfSlice<TSlice> = TSlice extends { entities: Record<any, infer E> }
  ? Exclude<E, undefined>
  : never;

interface ListResult<TEntity> {
  ids: ReadonlyArray<EntityId>;
  result: TEntity[];
}

interface EntitiesCache<TEntity> {
  all?: ListResult<TEntity>;
  many: LRU<string, TEntity[]>;
  where: LRU<string, ListResult<TEntity>>;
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

/** Returns `prev` when both lists hold the same items in the same order (keeps references stable). */
function reuseIfSame<T>(prev: T[] | undefined, next: T[]): T[] {
  if (!prev || prev.length !== next.length) return next;
  for (let i = 0; i < next.length; i++) {
    if (!Object.is(prev[i], next[i])) return next;
  }
  return prev;
}

function readEntity<TEntity>(
  entities: Record<EntityId, TEntity | undefined>,
  id: EntityId
): TEntity | undefined {
  return hasOwn.call(entities, id) ? entities[id] : undefined;
}

function createEntityLensImpl<
  TState,
  TEntity,
  K extends keyof TState = keyof TState
>(
  sliceKey: K,
  options: EntityLensOptions = {}
): EntityLens<TState, TEntity> {
  const maxSize = options.maxSize ?? 500;
  const entityCaches = new WeakMap<object, EntitiesCache<TEntity>>();
  const predicateKeys = new WeakMap<object, string>();
  let predicateCounter = 0;

  function getSlice(state: TState): EntitySliceState<TEntity> | undefined {
    if (!state || typeof state !== 'object') return undefined;
    if (!hasOwn.call(state, sliceKey)) return undefined;
    const rawSlice = (state as Record<keyof TState, unknown>)[sliceKey];
    if (!rawSlice || typeof rawSlice !== 'object') return undefined;
    return rawSlice as unknown as EntitySliceState<TEntity>;
  }

  function entitiesOf(slice: EntitySliceState<TEntity>): Record<EntityId, TEntity | undefined> {
    const entities = slice.entities;
    return entities && typeof entities === 'object'
      ? (entities as Record<EntityId, TEntity | undefined>)
      : EMPTY_ENTITIES_MAP;
  }

  // `ids` is read once per slice object (slices may expose it through a getter).
  const sliceIds = new WeakMap<object, ReadonlyArray<EntityId>>();
  function idsOf(slice: EntitySliceState<TEntity>): ReadonlyArray<EntityId> {
    let ids = sliceIds.get(slice);
    if (ids === undefined) {
      const raw = slice.ids;
      ids = Array.isArray(raw) ? raw : EMPTY_IDS;
      sliceIds.set(slice, ids);
    }
    return ids;
  }

  function cacheFor(entities: object): EntitiesCache<TEntity> {
    let cache = entityCaches.get(entities);
    if (!cache) {
      cache = {
        many: new LRU<string, TEntity[]>(maxSize),
        where: new LRU<string, ListResult<TEntity>>(maxSize)
      };
      entityCaches.set(entities, cache);
    }
    return cache;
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
    let lastEntities: object | undefined;
    let lastResult: TEntity | undefined;

    return (state: TState): TEntity | undefined => {
      const slice = getSlice(state);
      if (!slice) return undefined;
      const entities = entitiesOf(slice);
      if (entities === lastEntities) return lastResult;
      lastEntities = entities;
      lastResult = readEntity(entities, id);
      return lastResult;
    };
  }

  function selectIds(state: TState): Array<EntityId> {
    const slice = getSlice(state);
    return slice ? (idsOf(slice) as Array<EntityId>) : EMPTY_IDS;
  }

  function selectTotal(state: TState): number {
    const slice = getSlice(state);
    return slice ? idsOf(slice).length : 0;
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
    let lastEntities: object | undefined;
    let lastResult: TEntity[] | undefined;

    return (state: TState): TEntity[] => {
      const slice = getSlice(state);
      if (!slice) return EMPTY_LIST;
      const entities = entitiesOf(slice);
      if (entities === lastEntities && lastResult) return lastResult;
      const cache = cacheFor(entities);
      let result = cache.many.get(cacheKey);
      if (result === undefined) {
        const items: TEntity[] = [];
        for (let i = 0; i < requestedIds.length; i++) {
          const entity = readEntity(entities, requestedIds[i]);
          if (entity !== undefined) items.push(entity);
        }
        result = reuseIfSame(lastResult, items);
        cache.many.set(cacheKey, result);
      }
      lastEntities = entities;
      lastResult = result;
      return result;
    };
  }

  function selectAll(state: TState): TEntity[] {
    const slice = getSlice(state);
    if (!slice) return EMPTY_LIST;
    const entities = entitiesOf(slice);
    const ids = idsOf(slice);
    const cache = cacheFor(entities);
    if (cache.all && cache.all.ids === ids) return cache.all.result;
    const all: TEntity[] = [];
    for (let i = 0; i < ids.length; i++) {
      const entity = readEntity(entities, ids[i]);
      if (entity !== undefined) all.push(entity);
    }
    cache.all = { ids, result: all };
    return all;
  }

  function selectEntities(state: TState): Record<EntityId, TEntity | undefined> {
    const slice = getSlice(state);
    return slice ? entitiesOf(slice) : EMPTY_ENTITIES_MAP;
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

    let lastEntities: object | undefined;
    let lastIds: ReadonlyArray<EntityId> | undefined;
    let lastResult: TEntity[] | undefined;

    return (state: TState): TEntity[] => {
      const slice = getSlice(state);
      if (!slice) return EMPTY_LIST;
      const entities = entitiesOf(slice);
      const ids = idsOf(slice);
      if (entities === lastEntities && ids === lastIds && lastResult) return lastResult;
      const cache = cacheFor(entities);
      const cached = cache.where.get(effectiveKey);
      let result: TEntity[];
      if (cached && cached.ids === ids) {
        result = cached.result;
      } else {
        const filtered: TEntity[] = [];
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          const entity = readEntity(entities, id);
          if (entity !== undefined && predicate(entity, id)) filtered.push(entity);
        }
        result = reuseIfSame(lastResult, filtered);
        cache.where.set(effectiveKey, { ids, result });
      }
      lastEntities = entities;
      lastIds = ids;
      lastResult = result;
      return result;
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

/**
 * Pre-typed entity-lens factory: infers the entity type from `RootState[sliceKey]`.
 *
 * @example
 * const todosLens = createEntityLens.withTypes<RootState>()('todos');
 * const todo = useSmartSelector(todosLens.selectById(id), { slice: 'todos' }); // Todo | undefined
 */
export type CreateEntityLensWithTypes<TState> = <K extends keyof TState>(
  sliceKey: K,
  options?: EntityLensOptions
) => EntityLens<TState, EntityOfSlice<TState[K]>>;

export interface CreateEntityLens {
  /**
   * Creates WeakMap + LRU-cached selectors for a Redux Toolkit `createEntityAdapter` slice
   * (`{ ids, entities }`). List results are memoized on the slice's `ids` / `entities`
   * references, so non-entity slice fields (`status`, `error`) never produce new arrays.
   *
   * @example
   * const todosLens = createEntityLens<RootState, Todo, 'todos'>('todos');
   * const visible = useSmartSelector(todosLens.selectAll, { slice: 'todos' });
   */
  <TState, TEntity, K extends keyof TState = keyof TState>(
    sliceKey: K,
    options?: EntityLensOptions
  ): EntityLens<TState, TEntity>;
  /** Returns a factory bound to `RootState` that infers the entity type from the slice. */
  withTypes: <TState>() => CreateEntityLensWithTypes<TState>;
}

export const createEntityLens: CreateEntityLens = Object.assign(createEntityLensImpl, {
  withTypes:
    <TState,>(): CreateEntityLensWithTypes<TState> =>
    <K extends keyof TState>(sliceKey: K, options?: EntityLensOptions) =>
      createEntityLensImpl<TState, EntityOfSlice<TState[K]>, K>(sliceKey, options)
});
