import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

interface User {
  name: string
  email: string
}

interface Product {
  id: number
  name: string
}

interface Products {
  items: Product[]
}

interface Modal {
  isOpen: boolean
}

interface AppState {
  user: User
  products: Products
  ui: {
    modal: Modal
  }
}

const initialState: AppState = {
  user: {
    name: 'John Doe',
    email: 'john@example.com'
  },
  products: {
    items: [
      { id: 1, name: 'Product 1' },
      { id: 2, name: 'Product 2' }
    ]
  },
  ui: {
    modal: {
      isOpen: false
    }
  }
}

const appSlice = createSlice({
  name: 'app',
  initialState,
  reducers: {
    updateName: (state, action: PayloadAction<string>) => {
      state.user.name = action.payload
    },
    updateEmail: (state, action: PayloadAction<string>) => {
      state.user.email = action.payload
    },
    addProduct: (state, action: PayloadAction<Product>) => {
      state.products.items.push(action.payload)
    },
    toggleModal: (state) => {
      state.ui.modal.isOpen = !state.ui.modal.isOpen
    }
  }
})

export const { updateName, updateEmail, addProduct, toggleModal } = appSlice.actions
export default appSlice
