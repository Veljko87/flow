# FluxDoc

A hyper-minimalist, reactive live visual document processor: wire nodes (data, inputs, formulas, dates, combiners, documents) into pipelines that compile live values into formatted documents. See `CLAUDE.md` for the full specification.

**Status: Phase 1 — reactive spine** (DAG engine, typed handles, cycle rejection, Data / Input / Formula / Date / Combiner / Document nodes).

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # engine smoke tests (topo order, cycle rejection, sandbox, debounce)
npm run build    # typecheck + production build
```
