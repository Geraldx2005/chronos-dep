# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Chronos is a client-side (no backend) React SPA that generates print-ready PDF sheets of coupon/label tokens, each embedding a QR code, from an uploaded Excel file. Everything — Excel parsing, QR generation, PDF rendering, PDF merging, trim-mark drawing — happens in the browser.

## Commands

```
npm run dev       # start Vite dev server
npm run build     # production build
npm run preview   # preview a production build
npm run lint      # eslint .
```

There is no test suite/framework configured in this repo.

Note: `vite` is aliased to `npm:rolldown-vite` via `package.json` `overrides` — don't "fix" this to plain `vite`.

## Architecture

### State: two contexts, different lifetimes

- **`LayoutProvider`** (`src/context/LayoutProvider.jsx`) — wraps the whole app in `main.jsx`. Holds all paper/coupon geometry: paper & coupon width/height, margins, gaps, orientation, unit (mm/in), and `fontScale`. **All dimensions are stored internally in PDF points**; UI components convert to/from mm or inches for display. The `MM_TO_PT` conversion constant (`2.834645669`) is duplicated locally in several files (`LayoutProvider`, `GapInput`, `MarginInput`, `SizeConfigPanel`, `GeneratePDF`) rather than imported from one place — keep that in mind when changing the conversion factor.
- **`RefreshProvider`** (`src/context/RefreshContext.jsx`) — wraps inside `App.jsx`. Holds the parsed `coupons` array (rows from the uploaded Excel file) and a `resetSignal`. `handleRefresh()` clears coupons and bumps `resetSignal` to a new random value, which is used as a React `key` on `GeneratePDF` (see `UploadExcel.jsx`) to force a full remount/reset of the generation pipeline.

Any change to paper size, coupon size, orientation, or gaps must call `handleRefresh()` (see `SizeConfigPanel`, `Orientation`, `PresetOption`) because the coupon grid depends on all of these — stale coupons/QRs would otherwise misalign silently.

### UI structure

- `App.jsx` → `PresetHolder` (left/main pane: paper size preset picker, tabbed A/B/C-series + US sizes) + `Panel` (right pane: `SizeConfigPanel`, `MarginConfigPanel`, `Orientation` (+ `GapInput`), `UploadExcel`).
- Selecting a preset in `PresetOption.jsx` sets paper size, forces mm units, clears manual margin override, and calls `handleRefresh()`.
- `MarginConfigPanel` / `MarginInput` let the user override the auto-computed margins by hand; doing so sets `userMarginOverride = true`, which disables the auto margin recompute effect in `GeneratePDF.jsx`.

### Generation pipeline (`src/components/GeneratePDF.jsx` + `src/workers/`)

QR generation, PDF page rendering, and PDF merge/trim-marks all run off the main thread in dedicated Web Worker pools (`src/workers/pdfWorkers.js` creates them lazily, sized off `navigator.hardwareConcurrency`) so the UI stays responsive and multi-core CPUs get used for large batches. Two `useEffect`s in `GeneratePDF.jsx` drive three phases (tracked via `phase` + `progress` state, rendered by `ProgressBar`):

1. **`qr`** (0–50%) — coupon rows are batched (`QR_BATCH_SIZE`) and dispatched to a pool of `qrWorker.js` workers. Each worker generates the main QR (from `qrCode` / `"Code URL"`) and internal QR (from `"Internal Code"`) **without** the `qrcode` package's normal browser renderer — that renderer calls `document.createElement('canvas')`, which doesn't exist in a Worker, so `qrWorker.js` reimplements the pixel-painting step on an `OffscreenCanvas` from `QRCode.create()`'s raw module matrix instead. Each worker also caches by QR value for the life of the tab.
2. **`pdf`** (50–90%) — coupons are chunked into per-page groups sized by `calculatePerPage()` (from `src/pdf/PDFDoc.js`) and each chunk is dispatched to a pool of `pdfRenderWorker.js` workers, which render it as its own `@react-pdf/renderer` `<Document>` and return PDF bytes. Rendering per-chunk (not one giant multi-page Document) is a deliberate memory/perf tradeoff for large batches, and parallelizing across workers is the main win over the old single-threaded loop.
3. **`merge`** (90–100%) — the per-chunk PDF buffers are sent to a single `pdfMergeWorker.js`, which merges them with `pdf-lib` (`utils/mergePDFBuffers.js`) then draws crop/trim marks (`utils/TrimMarksPDFLib.js`, `addTrimMarksToPDF`) using the same grid math as the layout.

Each of the two effects has its **own** staleness token (`qrRunIdRef` / `genRunIdRef`), not a shared one — both effects list `coupons` as a dependency, so sharing one counter meant the PDF effect's incidental re-fire (still gated on `isReady`) would invalidate the QR effect's in-flight run before its worker even responded. Keep them separate if you touch this code.

`src/pdf/PDFDoc.js` and `src/pdf/TokenTemplate.js` (the per-coupon visual layout: logo, QR, SKU code/name, internal-use QR, Montserrat font registration from `public/fonts/montserrat`) are written with `React.createElement` instead of JSX, on purpose. They're imported by the worker files, and this project pins `vite` to `rolldown-vite` (see below) — its OXC-based dev-mode Fast Refresh transform injects `window.$RefreshReg$` boilerplate into JSX files, which throws in a Worker (no `window` there). Plain `createElement` calls have no JSX for that transform to touch. If you add new worker-loaded React-rendering code, follow the same pattern rather than reaching for JSX.

`vite.config.js`'s `optimizeDeps.include` explicitly lists `buffer`, `pdf-lib`, `qrcode`, and `@react-pdf/renderer` — Vite's dependency scanner doesn't crawl into `new Worker(new URL(...))` calls, so without this, the first time a worker actually imports one of these in a fresh dev session, Vite discovers it lazily and force-reloads the page (wiping in-progress state). Pre-listing them avoids that.

### Known duplication — auto-margin calculation exists twice

- `GeneratePDF.jsx` has an internal `computeAutoMargins()` (gap-aware) that runs automatically whenever paper/coupon size or gaps change, unless `userMarginOverride` is set.
- `src/utils/computeAutoMargins.js` is a separate, simpler implementation (no gap awareness) used only by the manual "Reset Margin" button in `MarginConfigPanel.jsx`.

These two are **not** kept in sync — if you change margin-calculation behavior, check whether the change needs to be made in both places.

### Excel input contract

`UploadExcel.jsx` parses the first worksheet with `exceljs`, using row 1 as headers and building one object per subsequent non-empty row. `TokenTemplate.js` and `GeneratePDF.jsx` expect specific column names on each row object: `"Code URL"` (or a pre-set `qrCode` field), `"Internal Code"`, `"Product Code"`, `"Product Description"`. The output filename's job code/lot/job number are parsed from the *uploaded file's name* (`utils/parseJobMetaFromFileName.js`), not from spreadsheet contents.

### Styling

Tailwind v4 via `@tailwindcss/vite` (no `tailwind.config.js` — theme tokens are defined inline in `src/index.css` using `@theme`, e.g. `--color-nero-*`, `--color-denim-*`). MUI (`@mui/material`, `@mui/icons-material`) is used for a few icon components; Framer Motion is used for tab/panel transitions and progress UI.
