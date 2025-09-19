import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import React, { useState } from 'react';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { store } from './store';
import { store as normalStore } from './store-normal';
import { LensProvider, useSmartSelector, dispatchTransition } from 'react-lens-cache';
import { setName, mutateSome } from './store';
import { setName as setNameNormal, mutateSome as mutateSomeNormal } from './store-normal';
// Realistic test with actual render counting
let renderCount = 0;
let lensRenderCount = 0;
function NameNormal() {
    const name = useSelector((state) => state.user.name);
    renderCount++;
    console.log(`[Normal Redux] Name rendered (${renderCount})`);
    return _jsxs("h2", { children: ["Name: ", name] });
}
function NameLens() {
    const name = useSmartSelector((state) => state.user.name, { slice: 'user' });
    lensRenderCount++;
    console.log(`[Lens Cache] Name rendered (${lensRenderCount})`);
    return _jsxs("h2", { children: ["Name: ", name] });
}
const RowNormal = React.memo(({ id }) => {
    const item = useSelector((state) => state.rows.items[id]);
    renderCount++;
    console.log(`[Normal Redux] Row ${id} rendered (${renderCount})`);
    return _jsx("div", { style: { fontFamily: 'monospace', fontSize: '12px' }, children: item.val });
});
const RowLens = React.memo(({ id }) => {
    const item = useSmartSelector((state) => state.rows.items[id], { slice: 'rows' });
    lensRenderCount++;
    console.log(`[Lens Cache] Row ${id} rendered (${lensRenderCount})`);
    return _jsx("div", { style: { fontFamily: 'monospace', fontSize: '12px' }, children: item.val });
});
function GridNormal() {
    return (_jsx("div", { style: { height: 200, overflow: 'auto', border: '1px solid #ccc', padding: 8 }, children: Array.from({ length: 50 }, (_, i) => _jsx(RowNormal, { id: i }, i)) }));
}
function GridLens() {
    return (_jsx("div", { style: { height: 200, overflow: 'auto', border: '1px solid #ccc', padding: 8 }, children: Array.from({ length: 50 }, (_, i) => _jsx(RowLens, { id: i }, i)) }));
}
function RenameNormal() {
    const dispatch = useDispatch();
    return (_jsx("input", { placeholder: "type a name...", onChange: (e) => dispatch(setNameNormal(e.target.value)), style: { padding: 8, width: 240, marginBottom: 10 } }));
}
function RenameLens() {
    const dispatch = useDispatch();
    return (_jsx("input", { placeholder: "type a name...", onChange: (e) => dispatchTransition(dispatch, () => dispatch(setName(e.target.value))), style: { padding: 8, width: 240, marginBottom: 10 } }));
}
function MutateNormal() {
    const dispatch = useDispatch();
    return (_jsx("button", { onClick: () => dispatch(mutateSomeNormal()), style: { padding: '6px 12px', marginRight: 10 }, children: "Mutate Rows (Normal)" }));
}
function MutateLens() {
    const dispatch = useDispatch();
    return (_jsx("button", { onClick: () => dispatch(mutateSome()), style: { padding: '6px 12px', marginRight: 10 }, children: "Mutate Rows (Lens)" }));
}
function AppNormal() {
    renderCount++;
    console.log(`[Normal Redux] App rendered (${renderCount})`);
    return (_jsxs("div", { style: { padding: 10, border: '2px solid red', margin: 10 }, children: [_jsx("h3", { children: "Normal Redux (useSelector)" }), _jsx(RenameNormal, {}), _jsx(NameNormal, {}), _jsx(GridNormal, {}), _jsx(MutateNormal, {})] }));
}
function AppLens() {
    lensRenderCount++;
    console.log(`[Lens Cache] App rendered (${lensRenderCount})`);
    return (_jsxs("div", { style: { padding: 10, border: '2px solid green', margin: 10 }, children: [_jsx("h3", { children: "Lens Cache (useSmartSelector)" }), _jsx(RenameLens, {}), _jsx(NameLens, {}), _jsx(GridLens, {}), _jsx(MutateLens, {})] }));
}
function RealisticTest() {
    const [testType, setTestType] = useState('both');
    const [results, setResults] = useState({ normal: { renders: 0, time: 0 }, lens: { renders: 0, time: 0 } });
    const runTest = async (type) => {
        console.log(`🧪 Starting ${type} test...`);
        // Reset counters
        if (type === 'normal') {
            renderCount = 0;
        }
        else {
            lensRenderCount = 0;
        }
        const startTime = performance.now();
        // Simulate typing
        const input = document.querySelector(`input[placeholder*="name"]`);
        if (input) {
            input.focus();
            for (let i = 0; i < 5; i++) {
                input.value = `Test ${i}`;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        }
        const endTime = performance.now();
        const totalRenders = type === 'normal' ? renderCount : lensRenderCount;
        setResults(prev => ({
            ...prev,
            [type]: { renders: totalRenders, time: endTime - startTime }
        }));
        console.log(`✅ ${type} test completed:`, { renders: totalRenders, time: endTime - startTime });
    };
    const runBothTests = async () => {
        console.log('🚀 Running realistic performance test...');
        // Test Normal Redux
        setTestType('normal');
        await new Promise(resolve => setTimeout(resolve, 500));
        await runTest('normal');
        // Test Lens Cache
        setTestType('lens');
        await new Promise(resolve => setTimeout(resolve, 500));
        await runTest('lens');
        // Show both
        setTestType('both');
    };
    const improvement = results.normal.renders > 0 && results.lens.renders > 0
        ? ((results.normal.renders - results.lens.renders) / results.normal.renders * 100).toFixed(1)
        : 0;
    return (_jsxs("div", { style: { padding: '20px' }, children: [_jsx("h1", { children: "Realistic Performance Test" }), _jsx("p", { children: "Testing with 50 rows instead of 200 for more realistic results" }), _jsxs("div", { style: { marginBottom: '20px', padding: '15px', backgroundColor: '#f0f0f0' }, children: [_jsx("button", { onClick: runBothTests, style: { padding: '10px 20px', marginRight: '10px' }, children: "Run Realistic Test" }), _jsx("button", { onClick: () => setTestType('both'), style: { padding: '10px 20px', marginRight: '10px' }, children: "Show Both" }), _jsx("button", { onClick: () => setTestType('normal'), style: { padding: '10px 20px', marginRight: '10px' }, children: "Normal Only" }), _jsx("button", { onClick: () => setTestType('lens'), style: { padding: '10px 20px' }, children: "Lens Only" })] }), results.normal.renders > 0 && results.lens.renders > 0 && (_jsxs("div", { style: { marginBottom: '20px', padding: '15px', backgroundColor: '#e8f4fd' }, children: [_jsx("h3", { children: "\uD83D\uDCCA Realistic Test Results" }), _jsxs("p", { children: [_jsx("strong", { children: "Normal Redux:" }), " ", results.normal.renders, " renders in ", results.normal.time.toFixed(2), "ms"] }), _jsxs("p", { children: [_jsx("strong", { children: "Lens Cache:" }), " ", results.lens.renders, " renders in ", results.lens.time.toFixed(2), "ms"] }), _jsxs("p", { children: [_jsx("strong", { children: "Improvement:" }), " ", improvement, "% fewer renders"] })] })), testType === 'both' && (_jsxs("div", { style: { display: 'flex', gap: '20px' }, children: [_jsx(Provider, { store: normalStore, children: _jsx(AppNormal, {}) }), _jsx(Provider, { store: store, children: _jsx(LensProvider, { dev: { log: true }, children: _jsx(AppLens, {}) }) })] })), testType === 'normal' && (_jsx(Provider, { store: normalStore, children: _jsx(AppNormal, {}) })), testType === 'lens' && (_jsx(Provider, { store: store, children: _jsx(LensProvider, { dev: { log: true }, children: _jsx(AppLens, {}) }) }))] }));
}
export default RealisticTest;
