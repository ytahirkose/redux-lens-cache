import { configureStore } from '@reduxjs/toolkit'
import { applyRTKLensEnhancer } from 'react-lens-cache'
import appSlice from './store/slices/appSlice'

export const store = configureStore({
  reducer: {
    user: appSlice.reducer,
    products: appSlice.reducer,
    ui: appSlice.reducer,
  },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch