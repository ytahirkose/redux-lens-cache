import { useSmartSelector } from 'react-lens-cache'
import { useDispatch } from 'react-redux'
import { updateName, updateEmail, addProduct, toggleModal } from './store/slices/appSlice'
import { LensProvider } from 'react-lens-cache'
import type { RootState } from './store'

// Typed hook: `slice` is checked against RootState keys (a typo is a compile error)
const useAppSmartSelector = useSmartSelector.withTypes<RootState>()

function UserProfile() {
  const name = useAppSmartSelector(state => state.user.name, { slice: 'user' })
  const email = useAppSmartSelector(state => state.user.email, { slice: 'user' })
  const dispatch = useDispatch()

  return (
    <div style={{ padding: '20px', border: '1px solid #ccc', margin: '10px' }}>
      <h2>User Profile</h2>
      <div>
        <label>Name: </label>
        <input
          value={name}
          onChange={(e) => dispatch(updateName(e.target.value))}
          placeholder="Enter name"
        />
      </div>
      <div>
        <label>Email: </label>
        <input
          value={email}
          onChange={(e) => dispatch(updateEmail(e.target.value))}
          placeholder="Enter email"
        />
      </div>
    </div>
  )
}

function ProductList() {
  const products = useAppSmartSelector(state => state.products.items, { slice: 'products' })
  const dispatch = useDispatch()

  return (
    <div style={{ padding: '20px', border: '1px solid #ccc', margin: '10px' }}>
      <h2>Products</h2>
      <button onClick={() => dispatch(addProduct({ id: Date.now(), name: `Product ${Date.now()}` }))}>
        Add Product
      </button>
      <ul>
        {products.map(product => (
          <li key={product.id}>{product.name}</li>
        ))}
      </ul>
    </div>
  )
}

function Modal() {
  const isOpen = useAppSmartSelector(state => state.ui.modal.isOpen, { slice: 'ui' })
  const dispatch = useDispatch()

  if (!isOpen) return null

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0,0,0,0.5)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center'
    }}>
      <div style={{
        background: 'white',
        padding: '20px',
        borderRadius: '8px',
        maxWidth: '400px'
      }}>
        <h3>Modal</h3>
        <p>This modal only re-renders when UI state changes!</p>
        <button onClick={() => dispatch(toggleModal())}>Close</button>
      </div>
    </div>
  )
}

function App() {
  const dispatch = useDispatch()

  return (
    <LensProvider dev={{ log: true }}>
      <div style={{ padding: '20px' }}>
        <h1>React Lens Cache Demo</h1>
        <p>Open DevTools console to see slice change logs</p>
        
        <button onClick={() => dispatch(toggleModal())}>
          Toggle Modal
        </button>

        <UserProfile />
        <ProductList />
        <Modal />
      </div>
    </LensProvider>
  )
}

export default App