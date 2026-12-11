import { configureStore } from '@reduxjs/toolkit'
import { applyRTKLensEnhancer } from 'react-lens-cache'
import appSlice from './store/slices/appSlice'

export const store = configureStore({
  // appSlice owns the whole `{ user, products, ui }` state; Immer's structural sharing keeps
  // untouched top-level keys referentially stable, so per-slice versions still work.
  reducer: appSlice.reducer,
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch