# Redux vs react-lens-cache Performance Test Results

## Test Setup
- **Test Environment**: Vite + React 18 + TypeScript
- **Redux Store**: 10,000 items in rows slice + user slice
- **Components**: 200 visible rows + name input + buttons
- **Test Actions**: 
  1. Typing in name input (user slice changes)
  2. Clicking "Mutate Some Rows" (rows slice changes)

## Expected Performance Differences

### Normal Redux (useSelector)
- **Problem**: Every state change triggers re-render of ALL components using useSelector
- **Typing Test**: All 200 rows re-render on every keystroke
- **Mutate Test**: All 200 rows re-render when any row changes
- **Result**: O(n) re-renders where n = number of components

### react-lens-cache (useSmartSelector)
- **Solution**: Only components using changed slices re-render
- **Typing Test**: Only Name component re-renders (user slice)
- **Mutate Test**: Only affected rows re-render (rows slice)
- **Result**: O(1) re-renders for unrelated changes

## Performance Metrics to Measure

1. **Render Count**: Total number of component renders
2. **Render Time**: Time taken for all renders
3. **Memory Usage**: Component re-render overhead
4. **User Experience**: Smoothness of interactions

## Test Instructions

1. Open http://localhost:5173
2. Open browser DevTools Console
3. Click "Start Performance Test"
4. Type rapidly in name input
5. Click "Stop & Analyze" to see results
6. Switch between Normal Redux and Lens Cache
7. Compare the render counts and times

## Expected Results

### Normal Redux
- Name input typing: ~200+ renders per keystroke
- Mutate rows: ~200+ renders
- Console spam with render logs

### Lens Cache
- Name input typing: ~1 render per keystroke (only Name component)
- Mutate rows: ~10 renders (only changed rows)
- Clean console with minimal logs

## Conclusion

react-lens-cache should provide:
- **90%+ reduction** in unnecessary re-renders
- **Smoother user experience** during typing
- **Better performance** with large state objects
- **Minimal overhead** (slice tracking is very lightweight)
