import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { db, ensureSeedProducts } from '../../services/db';

export const loadProducts = createAsyncThunk('products/loadAll', async () => {
  const items = await ensureSeedProducts();
  return items;
});

export const saveProduct = createAsyncThunk('products/save', async (product) => {
  await db.products.put(product);
  return product;
});

export const deleteProductById = createAsyncThunk('products/delete', async (id) => {
  await db.products.delete(id);
  return id;
});

export const bulkImportProducts = createAsyncThunk('products/bulkImport', async (rows) => {
  await db.products.bulkPut(rows);
  return rows;
});

const productsSlice = createSlice({
  name: 'products',
  initialState: {
    items: [],
    loading: false,
  },
  reducers: {
    deductLocalStock(state, action) {
      // action.payload = array of { productId, qty, isLoose, weightGrams }
      for (const line of action.payload) {
        const prod = state.items.find((p) => p.id === line.productId);
        if (prod) {
          const deduct = line.isLoose ? (line.weightGrams || 0) / 1000 : line.qty;
          prod.stock = Math.max(0, Number((prod.stock - deduct).toFixed(2)));
          db.products.put({ ...prod }).catch(() => {});
        }
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loadProducts.pending, (state) => {
        state.loading = true;
      })
      .addCase(loadProducts.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload;
      })
      .addCase(saveProduct.fulfilled, (state, action) => {
        const idx = state.items.findIndex((p) => p.id === action.payload.id);
        if (idx >= 0) {
          state.items[idx] = action.payload;
        } else {
          state.items.unshift(action.payload);
        }
      })
      .addCase(deleteProductById.fulfilled, (state, action) => {
        state.items = state.items.filter((p) => p.id !== action.payload);
      })
      .addCase(bulkImportProducts.fulfilled, (state, action) => {
        const existingMap = new Map(state.items.map((p) => [p.id, p]));
        for (const row of action.payload) {
          existingMap.set(row.id, row);
        }
        state.items = Array.from(existingMap.values());
      });
  },
});

export const { deductLocalStock } = productsSlice.actions;
export default productsSlice.reducer;
