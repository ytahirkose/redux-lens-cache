// Test TypeScript types for react-lens-cache
import { 
  useSmartSelector, 
  createSmartSelector, 
  applyRTKLensEnhancer,
  LensProvider,
  dispatchTransition 
} from 'react-lens-cache';

// Test that types are available
interface TestState {
  user: { name: string; email: string };
  products: { items: Array<{ id: number; name: string }> };
}

// Test useSmartSelector types
const TestComponent = () => {
  const name = useSmartSelector((state: TestState) => state.user.name, { slice: 'user' });
  const products = useSmartSelector((state: TestState) => state.products.items, { slice: 'products' });
  
  return { name, products };
};

// Test createSmartSelector types
const selectUserById = createSmartSelector(
  (state: TestState, id: number) => state.user,
  { key: (state, id) => id }
);

// Test that types are properly exported
type LensMeta = import('react-lens-cache').LensMeta;
type StoreWithLens = import('react-lens-cache').StoreWithLens;

console.log('✅ TypeScript types are working correctly!');
