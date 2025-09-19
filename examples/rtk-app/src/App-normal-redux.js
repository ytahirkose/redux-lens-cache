import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { Provider, useDispatch, useSelector } from 'react-redux';
import { store } from './store-normal';
import { setName, mutateSome } from './store-normal';
import { analyzer } from './performance-analyzer';
import React from 'react';
function Name() {
    const name = useSelector((state) => state.user.name);
    analyzer.logRender('Name');
    return _jsxs("h2", { style: { margin: '8px 0' }, children: ["Name: ", name] });
}
function Rename() {
    const dispatch = useDispatch();
    return (_jsx("input", { placeholder: "type a name...", onChange: (e) => dispatch(setName(e.target.value)), style: { padding: 8, width: 240 } }));
}
const Row = React.memo(({ id }) => {
    const item = useSelector((state) => state.rows.items[id]);
    analyzer.logRender(`Row-${id}`);
    return _jsx("div", { style: { fontFamily: 'monospace' }, children: item.val });
});
function Grid() {
    return (_jsx("div", { style: { height: 240, overflow: 'auto', border: '1px solid #ccc', padding: 8 }, children: Array.from({ length: 200 }, (_, i) => _jsx(Row, { id: i }, i)) }));
}
function MutateSome() {
    const dispatch = useDispatch();
    return (_jsx("button", { onClick: () => dispatch(mutateSome()), style: { padding: '6px 12px', marginTop: 8 }, children: "Mutate Some Rows (Normal Redux)" }));
}
export default function App() {
    analyzer.logRender('App');
    return (_jsxs(Provider, { store: store, children: [_jsx("h1", { children: "Normal Redux Performance Test" }), _jsx(Rename, {}), _jsx(Name, {}), _jsx(Grid, {}), _jsx(MutateSome, {})] }));
}
