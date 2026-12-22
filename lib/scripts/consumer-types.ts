// Type-checked by CI (`peers-min` job) in a fresh consumer with the OLDEST supported peers
// (redux 4, @reduxjs/toolkit 1.9, react 18, react-redux 8), without skipLibCheck.
import { configureStore, createEntityAdapter, createSlice } from '@reduxjs/toolkit';
import {
  applyRTKLensEnhancer,
  createEntityLens,
  createProxySelector,
  getLensMetrics,
  resetLensMetrics,
  useSmartSelector
} from 'react-lens-cache';

const todos = createEntityAdapter<{ id: string; title: string }>();
const slice = createSlice({ name: 'todos', initialState: todos.getInitialState(), reducers: {} });
export const store = configureStore({
  reducer: { todos: slice.reducer },
  enhancers: (defaults) => [...defaults, applyRTKLensEnhancer()]
});
type RootState = ReturnType<typeof store.getState>;
export const useAppSmartSelector = useSmartSelector.withTypes<RootState>();
export const lens = createEntityLens.withTypes<RootState>()('todos');
export const title: string | undefined = lens.selectById('a')(store.getState())?.title;
export const selectCount = createProxySelector((s: RootState) => s.todos.ids.length);
getLensMetrics(store);
resetLensMetrics(store);
