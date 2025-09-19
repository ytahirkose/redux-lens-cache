import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { Provider, useDispatch } from 'react-redux';
import { store } from './store';
import { LensProvider, useSmartSelector, dispatchTransition } from 'react-lens-cache';
import { setName, mutateSome } from './store';
import { analyzer } from './performance-analyzer';
import React from 'react';
function Name() {
    const name = useSmartSelector(s => s.user.name, { slice: 'user' });
    analyzer.logRender('Name');
    return _jsxs("h2", { style: { margin: '8px 0' }, children: ["Name: ", name] });
}
function Rename() {
    const dispatch = useDispatch();
    return (_jsx("input", { placeholder: "type a name...", onChange: (e) => dispatchTransition(dispatch, () => dispatch(setName(e.target.value))), style: { padding: 8, width: 240 } }));
}
const Row = React.memo(({ id }) => {
    const item = useSmartSelector((s) => s.rows.items[id], { slice: 'rows' });
    analyzer.logRender(`Row-${id}`);
    return _jsx("div", { style: { fontFamily: 'monospace' }, children: item.val });
});
function Grid() {
    return (_jsx("div", { style: { height: 240, overflow: 'auto', border: '1px solid #ccc', padding: 8 }, children: Array.from({ length: 200 }, (_, i) => _jsx(Row, { id: i }, i)) }));
}
function MutateSome() {
    const dispatch = useDispatch();
    return (_jsx("button", { onClick: () => dispatch(mutateSome()), style: { padding: '6px 12px', marginTop: 8 }, children: "Mutate Some Rows (Lens Cache)" }));
}
export default function App() {
    analyzer.logRender('App');
    return (_jsx(Provider, { store: store, children: _jsxs(LensProvider, { dev: { log: true }, children: [_jsx("h1", { children: "Lens Cache Performance Test" }), _jsx(Rename, {}), _jsx(Name, {}), _jsx(Grid, {}), _jsx(MutateSome, {})] }) }));
}
