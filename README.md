# NeuroView

A browser-based MRI viewer with full DICOM file upload support, real pixel-data rendering, compressed image decoding (JPEG 2000 & JPEG-LS), and a side-by-side comparison mode for temporal and multi-series review.

All processing is client-side — **no files are ever sent to a server.**

---

## Features

### DICOM Loading
- Drag-and-drop `.dcm` files or entire scan folders
- Single-frame and multi-frame DICOM support
- Folder traversal via the FileSystem API (drop a whole series directory)
- Sorted by `InstanceNumber` for correct anatomical ordering
- Reads all major DICOM tags: patient, study, modality, pixel spacing, field strength, institution

### Pixel Rendering Pipeline
| Transfer Syntax | UID | Decoder |
|---|---|---|
| Implicit / Explicit VR Little Endian (uncompressed) | `1.2.840.10008.1.2` / `1.2.840.10008.1.2.1` | Native typed arrays |
| JPEG 2000 Lossless | `1.2.840.10008.1.2.4.90` | OpenJPEG WASM |
| JPEG 2000 Lossy | `1.2.840.10008.1.2.4.91` | OpenJPEG WASM |
| JPEG-LS Lossless | `1.2.840.10008.1.2.4.80` | CharLS WASM |
| JPEG-LS Near-Lossless | `1.2.840.10008.1.2.4.81` | CharLS WASM |
| JPEG Baseline (Process 1) | `1.2.840.10008.1.2.4.50` | Browser native Image API |

- 8-bit, 16-bit (signed & unsigned), and 32-bit pixel data
- Rescale slope / intercept applied automatically
- WASM codecs are initialized lazily and cached as singletons — zero startup overhead for uncompressed files

### Windowing & Display
- Window center / width sliders with ranges derived from actual pixel data
- Drag-to-window on any viewport (horizontal = center, vertical = width)
- Four windowing presets: **Auto**, **Brain** (40/80), **Soft Tissue** (50/350), **Bone** (400/1800)
- Four colormaps: Grayscale, Hot, Cool, Spectrum
- Flip horizontal / vertical, rotate 90°
- Zoom slider (0.5× – 4×)

### Viewport Layouts
- **1×1** — single fullscreen viewport
- **1×2** — two viewports side by side
- **2×2** — four viewports (default: Axial / Coronal / Sagittal + extra axial)
- Scroll wheel navigation per viewport
- Cine playback (120 ms/frame)

### Compare Mode
A dedicated side-by-side review mode for temporal studies (before/after) or multi-sequence comparison.

- Activated via the **⊞ Columns** icon in the sidebar (glows purple when active)
- Each panel is fully independent:
  - Own DICOM drop zone — load a different series per panel
  - Own filmstrip with thumbnail previews
  - Own WC/WW, zoom, flip, rotate, and cine controls
  - Own metadata footer (patient, study date, modality, series, size)
- **Scroll lock** (default on): both panels advance to the same slice index simultaneously. A floating pill in the divider shows the current shared slice number.
- **Scroll free**: panels navigate independently — useful for comparing different-length series
- Toggle with the "Scroll locked / Scroll free" button in the compare toolbar

### Filmstrip
- Thumbnail strip rendered from real DICOM pixel data (windowed + colormapped)
- Click any thumbnail to jump to that slice
- Highlights the active slice with a cyan border

### DICOM Overlay
- Top-left: Patient name, modality/series, study date
- Top-right: Slice index / total, WC / WW, field strength
- Bottom: R / L orientation markers
- Toggled with the Eye button

### Demo Mode
Open without any files to explore with a procedurally generated synthetic brain scan. Includes simulated AI anomaly detection with severity badges and bounding boxes.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend framework | React 18 + TypeScript |
| Build tool | Vite 7 |
| Styling | Tailwind CSS v3 + shadcn/ui |
| DICOM parsing | `dicom-parser` |
| JPEG 2000 decoding | `@cornerstonejs/codec-openjpeg` (WASM) |
| JPEG-LS decoding | `@cornerstonejs/codec-charls` (WASM) |
| Backend | Express (serves static build + SQLite via Drizzle ORM) |
| Icons | `lucide-react` |
| Font | IBM Plex Sans + IBM Plex Mono (`@fontsource`) |

---

## Project Structure

```
neuroview/
├── client/
│   ├── public/
│   │   └── codecs/
│   │       ├── openjpegwasm_decode.wasm   # JPEG 2000 WASM binary
│   │       └── charlswasm_decode.wasm     # JPEG-LS WASM binary
│   └── src/
│       ├── lib/
│       │   ├── dicomLoader.ts   # DICOM parse + pixel pipeline + codec dispatch
│       │   └── mriUtils.ts      # Synthetic demo brain generator + anomaly detection
│       ├── pages/
│       │   └── viewer.tsx       # Main viewer UI (~1550 lines)
│       └── index.css            # Dark medical theme
├── server/
│   ├── index.ts                 # Express entry point
│   ├── routes.ts                # API routes
│   └── storage.ts               # Drizzle ORM storage layer
├── shared/
│   └── schema.ts                # SQLite schema (Drizzle)
├── script/
│   └── build.ts                 # Vite + esbuild orchestration
└── vite.config.ts
```

---

## Getting Started

### Prerequisites

- Node.js ≥ 18
- npm ≥ 9

### Install

```bash
git clone https://github.com/<your-username>/neuroview.git
cd neuroview
npm install
```

### Development

```bash
npm run dev
```

Opens at `http://localhost:5000`. The Express server and Vite dev server run on the same port. Hot module replacement is enabled.

### Production build

```bash
npm run build
```

Output:
- `dist/public/` — static frontend assets (deploy to any CDN or static host)
- `dist/index.cjs` — Express server bundle

### Run production server

```bash
NODE_ENV=production node dist/index.cjs
```

---

## Deployment

### Static hosting (Netlify, Vercel, S3, GitHub Pages)

The frontend is a fully static SPA. After `npm run build`, deploy `dist/public/` to any static host.

**Important:** The WASM codec files must be served from `/codecs/` at the root of the site:

```
/codecs/openjpegwasm_decode.wasm
/codecs/charlswasm_decode.wasm
```

These are included automatically in `dist/public/codecs/` (copied from `client/public/codecs/` by Vite).

### Self-hosted (Express)

```bash
npm run build
NODE_ENV=production node dist/index.cjs
```

The server listens on `PORT` env variable (default `5000`).

### WASM path override

If you need to serve the WASM files from a different path, edit `wasmLocateFile` in `client/src/lib/dicomLoader.ts`:

```ts
function wasmLocateFile(filename: string): string {
  return `/your-custom-path/${filename}`;
}
```

---

## DICOM Codec Architecture

Compressed DICOM decoding is handled in `client/src/lib/dicomLoader.ts` with a lazy-init pattern:

```
parseDicomFile(buffer)
  └── extractPixels(dataSet, tags, frameIndex)
        ├── if encapsulatedPixelData:
        │     ├── extractEncapsulatedFrame()   ← dicom-parser fragment extraction
        │     └── dispatch by transferSyntaxUID:
        │           ├── J2K_LOSSLESS / J2K_LOSSY   → decodeJ2K()   [OpenJPEG WASM]
        │           ├── JPEGLS_LOSSLESS / NEAR_LS   → decodeJpegLS() [CharLS WASM]
        │           └── JPEG_BASELINE               → decodeJpegBaseline() [browser Image API]
        └── if uncompressed: typed array read (Int16/Uint16/Uint8/Int32)
```

WASM modules are initialized once on first use (`getOpenJpegModule()` / `getCharlsModule()`) and held in module-level singletons. Each frame is decoded by:
1. Copying fragment bytes into the WASM heap via `decoder.getEncodedBuffer()`
2. Calling `decoder.decode()`
3. Reading `decoder.getFrameInfo()` and `decoder.getDecodedBuffer()`
4. Applying rescale slope/intercept to produce a `Float32Array`
5. Calling `decoder.delete()` to free WASM memory

---

## License

MIT
