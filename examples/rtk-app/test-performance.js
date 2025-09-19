// Performance test script for browser console
console.log('🧪 Performance Test Script Loaded');
console.log('📋 Instructions:');
console.log('1. Click "Start Performance Test"');
console.log('2. Type rapidly in the name input');
console.log('3. Click "Mutate Some Rows" button');
console.log('4. Click "Stop & Analyze"');
console.log('5. Switch between Normal Redux and Lens Cache');
console.log('6. Compare the results');

// Auto-run performance test
setTimeout(() => {
  console.log('🚀 Starting automated performance test...');
  
  // Test 1: Normal Redux
  console.log('📊 Testing Normal Redux...');
  if (window.analyzer) {
    window.analyzer.startAnalysis();
    
    // Simulate typing
    setTimeout(() => {
      console.log('⌨️  Simulating rapid typing...');
      const nameInput = document.querySelector('input[placeholder*="name"]');
      if (nameInput) {
        nameInput.focus();
        nameInput.value = 'Test User';
        nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, 1000);
    
    // Stop analysis after 3 seconds
    setTimeout(() => {
      window.analyzer.stopAnalysis();
      console.log('✅ Normal Redux test completed');
    }, 3000);
  }
}, 2000);

console.log('💡 Use window.analyzer.startAnalysis() and window.analyzer.stopAnalysis() manually for more control');
