import { configureStore, createSlice } from '@reduxjs/toolkit';
const user = createSlice({
    name: 'user',
    initialState: { name: 'Ada', age: 20 },
    reducers: {
        setName: (s, a) => { s.name = a.payload; },
        incAge: (s) => { s.age += 1; }
    }
});
const rows = createSlice({
    name: 'rows',
    initialState: { items: Array.from({ length: 10000 }, (_, i) => ({ id: i, val: `Row ${i}` })) },
    reducers: {
        mutateSome: (s) => {
            for (let i = 0; i < s.items.length; i += 1000)
                s.items[i].val = s.items[i].val + ' *';
        }
    }
});
export const { setName, incAge } = user.actions;
export const { mutateSome } = rows.actions;
// Normal Redux store without lens enhancer
export const store = configureStore({
    reducer: { user: user.reducer, rows: rows.reducer }
});
