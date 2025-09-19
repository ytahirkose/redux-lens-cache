import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect } from 'react';
import { Provider } from 'react-redux';
import { store } from './store';
import { store as normalStore } from './store-normal';
import { LensProvider } from 'react-lens-cache';
import NormalReduxApp from './App-normal-redux';
import LensCacheApp from './App-lens-cache';
import { analyzer } from './performance-analyzer';
function PerformanceTest() {
    const [testType, setTestType] = useState('normal');
    const [renderCount, setRenderCount] = useState(0);
    const [startTime, setStartTime] = useState(0);
    const [endTime, setEndTime] = useState(0);
    useEffect(() => {
        setRenderCount(prev => prev + 1);
        if (startTime) {
            setEndTime(performance.now());
        }
    });
    const startPerformanceTest = () => {
        setStartTime(performance.now());
        setEndTime(0);
        setRenderCount(0);
        analyzer.startAnalysis();
    };
    const stopPerformanceTest = () => {
        analyzer.stopAnalysis();
    };
    const renderTime = endTime - startTime;
    return (_jsxs("div", { style: { padding: '20px' }, children: [_jsx("h1", { children: "Redux Performance Comparison" }), _jsxs("div", { style: { marginBottom: '20px', padding: '10px', backgroundColor: '#f0f0f0' }, children: [_jsx("h3", { children: "Test Controls" }), _jsx("button", { onClick: () => setTestType('normal'), style: {
                            padding: '8px 16px',
                            marginRight: '10px',
                            backgroundColor: testType === 'normal' ? '#007bff' : '#ccc',
                            color: 'white',
                            border: 'none',
                            borderRadius: '4px'
                        }, children: "Normal Redux" }), _jsx("button", { onClick: () => setTestType('lens-cache'), style: {
                            padding: '8px 16px',
                            backgroundColor: testType === 'lens-cache' ? '#007bff' : '#ccc',
                            color: 'white',
                            border: 'none',
                            borderRadius: '4px'
                        }, children: "Lens Cache" }), _jsxs("div", { style: { marginTop: '10px' }, children: [_jsx("button", { onClick: startPerformanceTest, style: { padding: '8px 16px', marginRight: '10px' }, children: "Start Performance Test" }), _jsx("button", { onClick: stopPerformanceTest, style: { padding: '8px 16px', marginRight: '10px' }, children: "Stop & Analyze" }), _jsxs("span", { children: ["Render Count: ", renderCount] }), renderTime > 0 && _jsxs("span", { style: { marginLeft: '20px' }, children: ["Render Time: ", renderTime.toFixed(2), "ms"] })] })] }), _jsxs("div", { style: { border: '2px solid #333', padding: '10px' }, children: [_jsxs("h2", { children: ["Current Test: ", testType === 'normal' ? 'Normal Redux' : 'Lens Cache'] }), testType === 'normal' ? (_jsx(Provider, { store: normalStore, children: _jsx(NormalReduxApp, {}) })) : (_jsx(Provider, { store: store, children: _jsx(LensProvider, { dev: { log: true }, children: _jsx(LensCacheApp, {}) }) }))] }), _jsxs("div", { style: { marginTop: '20px', padding: '10px', backgroundColor: '#e8f4fd' }, children: [_jsx("h3", { children: "Test Instructions:" }), _jsxs("ol", { children: [_jsx("li", { children: "Click \"Start Performance Test\" to reset counters" }), _jsx("li", { children: "Type in the name input field rapidly" }), _jsx("li", { children: "Click \"Mutate Some Rows\" button" }), _jsx("li", { children: "Check browser console for render logs" }), _jsx("li", { children: "Compare render counts and times between both versions" })] }), _jsx("h4", { children: "Expected Results:" }), _jsxs("ul", { children: [_jsxs("li", { children: [_jsx("strong", { children: "Normal Redux:" }), " All 200 rows re-render on every state change"] }), _jsxs("li", { children: [_jsx("strong", { children: "Lens Cache:" }), " Only changed components re-render"] })] })] })] }));
}
export default PerformanceTest;
