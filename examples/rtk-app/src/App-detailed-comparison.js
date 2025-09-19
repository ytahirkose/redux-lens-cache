import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Provider } from 'react-redux';
import { store } from './store';
import { store as normalStore } from './store-normal';
import { LensProvider } from 'react-lens-cache';
import NormalReduxApp from './App-normal-redux';
import LensCacheApp from './App-lens-cache';
import { analyzer } from './performance-analyzer';
function DetailedComparison() {
    const [testType, setTestType] = useState('normal');
    const [testResults, setTestResults] = useState({
        normal: { renders: 0, time: 0, components: [] },
        lensCache: { renders: 0, time: 0, components: [] }
    });
    const runPerformanceTest = async (type) => {
        console.log(`🧪 Running ${type} performance test...`);
        // Reset analyzer
        analyzer.startAnalysis();
        const startTime = performance.now();
        // Simulate user interactions
        await new Promise(resolve => setTimeout(resolve, 100));
        // Simulate typing in name input
        const nameInput = document.querySelector('input[placeholder*="name"]');
        if (nameInput) {
            nameInput.focus();
            for (let i = 0; i < 10; i++) {
                nameInput.value = `Test User ${i}`;
                nameInput.dispatchEvent(new Event('input', { bubbles: true }));
                await new Promise(resolve => setTimeout(resolve, 50));
            }
        }
        // Simulate clicking mutate button
        const mutateButton = document.querySelector('button');
        if (mutateButton) {
            mutateButton.click();
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        const endTime = performance.now();
        analyzer.stopAnalysis();
        // Get results
        const totalRenders = Array.from(analyzer.renderCounts.values()).reduce((a, b) => a + b, 0);
        const renderTime = endTime - startTime;
        const components = Array.from(analyzer.renderCounts.keys());
        setTestResults(prev => ({
            ...prev,
            [type]: { renders: totalRenders, time: renderTime, components }
        }));
        console.log(`✅ ${type} test completed:`, { renders: totalRenders, time: renderTime });
    };
    const runBothTests = async () => {
        console.log('🚀 Starting comprehensive performance comparison...');
        // Test Normal Redux
        setTestType('normal');
        await new Promise(resolve => setTimeout(resolve, 1000));
        await runPerformanceTest('normal');
        // Test Lens Cache
        setTestType('lens-cache');
        await new Promise(resolve => setTimeout(resolve, 1000));
        await runPerformanceTest('lens-cache');
        console.log('📊 Test Results:', testResults);
    };
    const improvement = testResults.normal.renders > 0 && testResults.lensCache.renders > 0
        ? parseFloat(((testResults.normal.renders - testResults.lensCache.renders) / testResults.normal.renders * 100).toFixed(1))
        : 0;
    return (_jsxs("div", { style: { padding: '20px', fontFamily: 'Arial, sans-serif' }, children: [_jsx("h1", { children: "Redux Toolkit vs react-lens-cache Performance Comparison" }), _jsxs("div", { style: { marginBottom: '20px', padding: '15px', backgroundColor: '#f8f9fa', borderRadius: '8px' }, children: [_jsx("h3", { children: "Test Controls" }), _jsxs("div", { style: { marginBottom: '10px' }, children: [_jsx("button", { onClick: () => setTestType('normal'), style: {
                                    padding: '10px 20px',
                                    marginRight: '10px',
                                    backgroundColor: testType === 'normal' ? '#007bff' : '#6c757d',
                                    color: 'white',
                                    border: 'none',
                                    borderRadius: '4px',
                                    cursor: 'pointer'
                                }, children: "Test Normal Redux Toolkit" }), _jsx("button", { onClick: () => setTestType('lens-cache'), style: {
                                    padding: '10px 20px',
                                    backgroundColor: testType === 'lens-cache' ? '#007bff' : '#6c757d',
                                    color: 'white',
                                    border: 'none',
                                    borderRadius: '4px',
                                    cursor: 'pointer'
                                }, children: "Test react-lens-cache" })] }), _jsx("button", { onClick: runBothTests, style: {
                            padding: '12px 24px',
                            backgroundColor: '#28a745',
                            color: 'white',
                            border: 'none',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontSize: '16px',
                            fontWeight: 'bold'
                        }, children: "\uD83D\uDE80 Run Complete Performance Test" })] }), (testResults.normal.renders > 0 || testResults.lensCache.renders > 0) && (_jsxs("div", { style: { marginBottom: '20px', padding: '15px', backgroundColor: '#e8f4fd', borderRadius: '8px' }, children: [_jsx("h3", { children: "\uD83D\uDCCA Performance Test Results" }), _jsxs("div", { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }, children: [_jsxs("div", { children: [_jsx("h4", { children: "Redux Toolkit (useSelector)" }), _jsxs("p", { children: [_jsx("strong", { children: "Total Renders:" }), " ", testResults.normal.renders] }), _jsxs("p", { children: [_jsx("strong", { children: "Render Time:" }), " ", testResults.normal.time.toFixed(2), "ms"] }), _jsxs("p", { children: [_jsx("strong", { children: "Components:" }), " ", testResults.normal.components.length] })] }), _jsxs("div", { children: [_jsx("h4", { children: "react-lens-cache (useSmartSelector)" }), _jsxs("p", { children: [_jsx("strong", { children: "Total Renders:" }), " ", testResults.lensCache.renders] }), _jsxs("p", { children: [_jsx("strong", { children: "Render Time:" }), " ", testResults.lensCache.time.toFixed(2), "ms"] }), _jsxs("p", { children: [_jsx("strong", { children: "Components:" }), " ", testResults.lensCache.components.length] })] })] }), improvement > 0 && (_jsxs("div", { style: { marginTop: '15px', padding: '10px', backgroundColor: '#d4edda', borderRadius: '4px' }, children: [_jsx("h4", { children: "\uD83C\uDFAF Performance Improvement" }), _jsxs("p", { children: [_jsxs("strong", { children: [improvement, "% fewer renders"] }), " with react-lens-cache!"] }), _jsxs("p", { children: ["That's ", testResults.normal.renders - testResults.lensCache.renders, " unnecessary renders eliminated!"] })] }))] })), _jsxs("div", { style: { border: '2px solid #333', padding: '15px', borderRadius: '8px' }, children: [_jsxs("h2", { children: ["Current Test: ", testType === 'normal' ? 'Redux Toolkit (useSelector)' : 'react-lens-cache (useSmartSelector)'] }), testType === 'normal' ? (_jsx(Provider, { store: normalStore, children: _jsx(NormalReduxApp, {}) })) : (_jsx(Provider, { store: store, children: _jsx(LensProvider, { dev: { log: true }, children: _jsx(LensCacheApp, {}) }) }))] }), _jsxs("div", { style: { marginTop: '20px', padding: '15px', backgroundColor: '#fff3cd', borderRadius: '8px' }, children: [_jsx("h3", { children: "\uD83D\uDD0D Detailed Analysis" }), _jsxs("div", { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }, children: [_jsxs("div", { children: [_jsx("h4", { children: "Redux Toolkit Behavior" }), _jsxs("ul", { children: [_jsx("li", { children: "Every state change triggers ALL useSelector hooks" }), _jsx("li", { children: "200 Row components re-render on every keystroke" }), _jsx("li", { children: "High CPU usage during typing" }), _jsx("li", { children: "Poor performance with large state" }), _jsx("li", { children: "Memory overhead from unnecessary re-renders" })] })] }), _jsxs("div", { children: [_jsx("h4", { children: "react-lens-cache Behavior" }), _jsxs("ul", { children: [_jsx("li", { children: "Only components using changed slices re-render" }), _jsx("li", { children: "Only Name component re-renders during typing" }), _jsx("li", { children: "Minimal CPU usage" }), _jsx("li", { children: "Consistent performance regardless of state size" }), _jsx("li", { children: "Memory efficient with selective re-renders" })] })] })] })] }), _jsxs("div", { style: { marginTop: '20px', padding: '15px', backgroundColor: '#f8f9fa', borderRadius: '8px' }, children: [_jsx("h3", { children: "\uD83D\uDCCB Test Instructions" }), _jsxs("ol", { children: [_jsx("li", { children: "Click \"Run Complete Performance Test\" to automatically test both versions" }), _jsx("li", { children: "Or manually switch between versions and interact with the UI" }), _jsx("li", { children: "Type in the name input field to see render differences" }), _jsx("li", { children: "Click \"Mutate Some Rows\" to see slice-based optimization" }), _jsx("li", { children: "Check browser console for detailed render logs" })] })] })] }));
}
export default DetailedComparison;
