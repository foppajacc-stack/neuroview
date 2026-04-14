/**
 * dicomLoader.ts
 *
 * Pure client-side DICOM parser using dicom-parser.
 * No cornerstone-wado-image-loader (avoids WebWorker / SharedArrayBuffer issues
 * in sandboxed iframes and static deployments).
 *
 * Supports:
 *  - Uncompressed DICOM (Explicit/Implicit VR Little Endian)
 *  - 8-bit, 16-bit (signed & unsigned) pixel data
 *  - Multi-frame DICOM (one file = all slices)
 *  - Single-frame series (folder of .dcm files, sorted by InstanceNumber)
 *  - JPEG 2000 Lossless/Lossy via @cornerstonejs/codec-openjpeg (WASM)
 *  - JPEG-LS Lossless/Near-Lossless via @cornerstonejs/codec-charls (WASM)
 *  - JPEG Baseline (Process 1) encapsulated pixel data
 */

// dicom-parser ships as UMD — import the namespace and resolve .parseDicom
import * as dicomParserModule from "dicom-parser";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dicomParser: any = (dicomParserModule as any).default ?? dicomParserModule;

// ─── Transfer Syntax UIDs ──────────────────────────────────────────────────────

const TS = {
  // JPEG 2000
  J2K_LOSSLESS: "1.2.840.10008.1.2.4.90",
  J2K_LOSSY:    "1.2.840.10008.1.2.4.91",
  // JPEG-LS
  JPEGLS_LOSSLESS:     "1.2.840.10008.1.2.4.80",
  JPEGLS_NEAR_LOSSLESS:"1.2.840.10008.1.2.4.81",
} as const;

// ─── Codec singletons (initialized lazily, once) ───────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let openjpegModule: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let charlsModule: any = null;

/** Resolve WASM file path — works in dev (Vite) and after static deploy */
function wasmLocateFile(filename: string): string {
  // Vite copies public/ contents to dist/public/ at root of the deployed site.
  // In dev the public folder is served at /, same convention.
  return `/codecs/${filename}`;
}

async function getOpenJpegModule(): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (openjpegModule) return openjpegModule;
  try {
    // Dynamic import so Vite doesn't try to analyze the WASM reference at build time
    const init = (await import("@cornerstonejs/codec-openjpeg/decodewasmjs")).default;
    openjpegModule = await init({ locateFile: wasmLocateFile });
    return openjpegModule;
  } catch (err) {
    console.error("[dicomLoader] OpenJPEG WASM init failed:", err);
    throw err;
  }
}

async function getCharlsModule(): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (charlsModule) return charlsModule;
  try {
    const init = (await import("@cornerstonejs/codec-charls/decodewasmjs")).default;
    charlsModule = await init({ locateFile: wasmLocateFile });
    return charlsModule;
  } catch (err) {
    console.error("[dicomLoader] CharLS WASM init failed:", err);
    throw err;
  }
}

// ─── Public types ─────────────────────────────────────────────────────────────

export interface DicomTag {
  patientName: string;
  patientId: string;
  studyDate: string;
  modality: string;
  seriesDescription: string;
  institutionName: string;
  rows: number;
  cols: number;
  bitsAllocated: number;
  bitsStored: number;
  pixelRepresentation: number; // 0=unsigned, 1=signed
  samplesPerPixel: number;
  windowCenter: number;
  windowWidth: number;
  rescaleIntercept: number;
  rescaleSlope: number;
  sliceThickness: string;
  spacingBetweenSlices: string;
  pixelSpacing: string;
  instanceNumber: number;
  numberOfFrames: number;
  transferSyntaxUid: string;
  imageOrientationPatient: string;
  imagePositionPatient: string;
  manufacturer: string;
  magneticFieldStrength: string;
  seriesNumber: number;
}

export interface DicomSlice {
  index: number;          // 0-based slice index in the series
  instanceNumber: number; // DICOM (0020,0013)
  tags: DicomTag;
  /** Raw pixel data as Float32Array (one value per pixel, after rescale) */
  pixels: Float32Array;
  rows: number;
  cols: number;
  /** Min and max of the raw rescaled pixels (for auto-windowing) */
  pixelMin: number;
  pixelMax: number;
}

export interface DicomSeries {
  slices: DicomSlice[];
  tags: DicomTag;          // tags from first slice
  isMultiFrame: boolean;
}

// ─── Tag reading helpers ───────────────────────────────────────────────────────

function str(ds: dicomParser.DataSet, tag: string, fallback = ""): string {
  try { return (ds.string(tag) ?? fallback).trim(); } catch { return fallback; }
}
function num(ds: dicomParser.DataSet, tag: string, fallback = 0): number {
  try { const v = ds.floatString(tag); return v !== undefined ? v : fallback; } catch { return fallback; }
}
function uint16(ds: dicomParser.DataSet, tag: string, fallback = 0): number {
  try { const v = ds.uint16(tag); return v !== undefined ? v : fallback; } catch { return fallback; }
}

function readTags(ds: dicomParser.DataSet): DicomTag {
  const bitsAllocated = uint16(ds, "x00280100", 16);
  const bitsStored = uint16(ds, "x00280101", bitsAllocated);
  const pixelRepresentation = uint16(ds, "x00280103", 0);

  // Window center/width — may be DS (decimal string) with multiple values
  let wc = 0, ww = 256;
  try {
    const wcStr = ds.string("x00281050") ?? "";
    const wwStr = ds.string("x00281051") ?? "";
    // Pick first value if backslash-separated
    wc = parseFloat(wcStr.split("\\")[0]) || 0;
    ww = parseFloat(wwStr.split("\\")[0]) || 256;
  } catch { /* use defaults */ }

  return {
    patientName: str(ds, "x00100010", "Anonymous"),
    patientId: str(ds, "x00100020", ""),
    studyDate: str(ds, "x00080020", ""),
    modality: str(ds, "x00080060", "MR"),
    seriesDescription: str(ds, "x0008103e", ""),
    institutionName: str(ds, "x00080080", ""),
    rows: uint16(ds, "x00280010", 0),
    cols: uint16(ds, "x00280011", 0),
    bitsAllocated,
    bitsStored,
    pixelRepresentation,
    samplesPerPixel: uint16(ds, "x00280002", 1),
    windowCenter: wc,
    windowWidth: ww || 256,
    rescaleIntercept: num(ds, "x00281052", 0),
    rescaleSlope: num(ds, "x00281053", 1),
    sliceThickness: str(ds, "x00500088") || str(ds, "x00180050", ""),
    spacingBetweenSlices: str(ds, "x00180088", ""),
    pixelSpacing: str(ds, "x00280030", ""),
    instanceNumber: parseInt(str(ds, "x00200013", "0")) || 0,
    numberOfFrames: parseInt(str(ds, "x00280008", "1")) || 1,
    transferSyntaxUid: str(ds, "x00020010", ""),
    imageOrientationPatient: str(ds, "x00200037", ""),
    imagePositionPatient: str(ds, "x00200032", ""),
    manufacturer: str(ds, "x00080070", ""),
    magneticFieldStrength: str(ds, "x00180087", ""),
    seriesNumber: parseInt(str(ds, "x00200011", "0")) || 0,
  };
}

// ─── JPEG 2000 decoding ────────────────────────────────────────────────────────

/**
 * Decode a single JPEG 2000 codestream (raw J2K bytes) into a pixel buffer.
 * Returns Float32Array with rescale applied.
 */
async function decodeJ2K(
  frameBytes: Uint8Array,
  tags: DicomTag
): Promise<Float32Array> {
  const mod = await getOpenJpegModule();
  const { rows, cols, bitsAllocated, pixelRepresentation, rescaleSlope, rescaleIntercept } = tags;
  const pixelCount = rows * cols;

  const decoder = new mod.J2KDecoder();
  try {
    // Copy frame data into WASM heap
    const encodedBuffer = decoder.getEncodedBuffer(frameBytes.length);
    encodedBuffer.set(frameBytes);

    decoder.decode();

    const frameInfo = decoder.getFrameInfo();
    const decodedBuffer = decoder.getDecodedBuffer();

    // Build the output Float32Array from the decoded buffer
    const result = new Float32Array(pixelCount);
    const slope = rescaleSlope || 1;
    const intercept = rescaleIntercept || 0;

    // frameInfo.bitsPerSample tells us how many bits the codec actually used
    const bps = frameInfo.bitsPerSample || bitsAllocated;
    const isSigned = frameInfo.isSigned ?? (pixelRepresentation === 1);

    if (bps <= 8) {
      for (let i = 0; i < pixelCount; i++) {
        result[i] = decodedBuffer[i] * slope + intercept;
      }
    } else {
      // 16-bit output — decodedBuffer is Uint8Array, interpret as 16-bit LE
      const view = new DataView(decodedBuffer.buffer, decodedBuffer.byteOffset, decodedBuffer.byteLength);
      const bytesPerPx = bps <= 16 ? 2 : 4;
      for (let i = 0; i < pixelCount; i++) {
        const raw = bytesPerPx === 2
          ? (isSigned ? view.getInt16(i * 2, true) : view.getUint16(i * 2, true))
          : view.getInt32(i * 4, true);
        result[i] = raw * slope + intercept;
      }
    }

    return result;
  } finally {
    decoder.delete();
  }
}

// ─── JPEG-LS decoding ──────────────────────────────────────────────────────────

/**
 * Decode a single JPEG-LS codestream into a pixel buffer.
 * Returns Float32Array with rescale applied.
 */
async function decodeJpegLS(
  frameBytes: Uint8Array,
  tags: DicomTag
): Promise<Float32Array> {
  const mod = await getCharlsModule();
  const { rows, cols, bitsAllocated, pixelRepresentation, rescaleSlope, rescaleIntercept } = tags;
  const pixelCount = rows * cols;

  const decoder = new mod.JpegLSDecoder();
  try {
    const encodedBuffer = decoder.getEncodedBuffer(frameBytes.length);
    encodedBuffer.set(frameBytes);

    decoder.decode();

    const frameInfo = decoder.getFrameInfo();
    const decodedBuffer = decoder.getDecodedBuffer();

    const result = new Float32Array(pixelCount);
    const slope = rescaleSlope || 1;
    const intercept = rescaleIntercept || 0;

    const bps = frameInfo.bitsPerSample || bitsAllocated;
    const isSigned = frameInfo.isSigned ?? (pixelRepresentation === 1);

    if (bps <= 8) {
      for (let i = 0; i < pixelCount; i++) {
        result[i] = decodedBuffer[i] * slope + intercept;
      }
    } else {
      const view = new DataView(decodedBuffer.buffer, decodedBuffer.byteOffset, decodedBuffer.byteLength);
      const bytesPerPx = bps <= 16 ? 2 : 4;
      for (let i = 0; i < pixelCount; i++) {
        const raw = bytesPerPx === 2
          ? (isSigned ? view.getInt16(i * 2, true) : view.getUint16(i * 2, true))
          : view.getInt32(i * 4, true);
        result[i] = raw * slope + intercept;
      }
    }

    return result;
  } finally {
    decoder.delete();
  }
}

// ─── Fragment extraction helpers ───────────────────────────────────────────────

/**
 * Extract a single frame's raw bytes from encapsulated pixel data.
 * Uses dicom-parser's built-in fragment helpers.
 */
function extractEncapsulatedFrame(
  ds: dicomParser.DataSet,
  frameIndex: number,
  numFrames: number
): Uint8Array {
  const pixelEl = ds.elements["x7fe00010"] as any;
  if (!pixelEl?.encapsulatedPixelData) {
    throw new Error("Not encapsulated pixel data");
  }

  // Build or retrieve basic offset table
  let basicOffsetTable: number[] = [];
  try {
    basicOffsetTable = dicomParser.createJPEGBasicOffsetTable(ds, pixelEl);
  } catch {
    // BOT may be empty — fall through with empty array, dicom-parser handles it
    basicOffsetTable = [];
  }

  const fragments: dicomParser.Fragment[] = pixelEl.fragments ?? [];

  // readEncapsulatedImageFrame returns a Uint8Array for the given frame
  const frameData = dicomParser.readEncapsulatedImageFrame(
    ds,
    pixelEl,
    frameIndex,
    basicOffsetTable,
    fragments
  );

  return frameData;
}

// ─── Pixel extraction ─────────────────────────────────────────────────────────

/**
 * Extract raw pixel data for a single frame and return a Float32Array
 * with rescale applied: value = pixel * rescaleSlope + rescaleIntercept.
 *
 * Now async to support JPEG 2000 / JPEG-LS WASM decoding.
 */
async function extractPixels(
  ds: dicomParser.DataSet,
  tags: DicomTag,
  frameIndex = 0
): Promise<Float32Array> {
  const { rows, cols, bitsAllocated, pixelRepresentation, rescaleSlope, rescaleIntercept, numberOfFrames, transferSyntaxUid } = tags;
  const pixelCount = rows * cols;
  const bytesPerPixel = bitsAllocated <= 8 ? 1 : 2;
  const frameByteLength = pixelCount * bytesPerPixel;

  const pixelEl0 = ds.elements["x7fe00010"] as any;

  // ── Encapsulated (compressed) pixel data ──────────────────────────────────
  if (pixelEl0?.encapsulatedPixelData) {
    const tsUid = (transferSyntaxUid || "").trim();

    let frameBytes: Uint8Array;
    try {
      frameBytes = extractEncapsulatedFrame(ds, frameIndex, numberOfFrames);
    } catch (err) {
      console.warn("[dicomLoader] fragment extraction failed:", err);
      return new Float32Array(pixelCount).fill(0);
    }

    // JPEG 2000 (Lossless & Lossy)
    if (tsUid === TS.J2K_LOSSLESS || tsUid === TS.J2K_LOSSY) {
      try {
        return await decodeJ2K(frameBytes, tags);
      } catch (err) {
        console.error("[dicomLoader] J2K decode failed:", err);
        return new Float32Array(pixelCount).fill(0);
      }
    }

    // JPEG-LS (Lossless & Near-Lossless)
    if (tsUid === TS.JPEGLS_LOSSLESS || tsUid === TS.JPEGLS_NEAR_LOSSLESS) {
      try {
        return await decodeJpegLS(frameBytes, tags);
      } catch (err) {
        console.error("[dicomLoader] JPEG-LS decode failed:", err);
        return new Float32Array(pixelCount).fill(0);
      }
    }

    // JPEG Baseline (Process 1) — decode via browser's native JPEG support
    if (tsUid === "1.2.840.10008.1.2.4.50" || tsUid === "1.2.840.10008.1.2.4.51") {
      try {
        return await decodeJpegBaseline(frameBytes, tags);
      } catch (err) {
        console.warn("[dicomLoader] JPEG Baseline decode failed:", err);
        return new Float32Array(pixelCount).fill(0);
      }
    }

    // Unknown encapsulated transfer syntax — return zeros
    console.warn("[dicomLoader] Unsupported encapsulated TS:", tsUid);
    return new Float32Array(pixelCount).fill(0);
  }

  // ── Uncompressed pixel data ────────────────────────────────────────────────
  const pixelEl = ds.elements["x7fe00010"];
  if (!pixelEl) return new Float32Array(pixelCount).fill(0);

  const byteArray = ds.byteArray;
  const offset = pixelEl.dataOffset + frameIndex * frameByteLength;

  const result = new Float32Array(pixelCount);
  const slope = rescaleSlope || 1;
  const intercept = rescaleIntercept || 0;

  if (bitsAllocated <= 8) {
    for (let i = 0; i < pixelCount; i++) {
      result[i] = byteArray[offset + i] * slope + intercept;
    }
  } else if (bitsAllocated === 16) {
    const view = new DataView(byteArray.buffer, byteArray.byteOffset + offset, frameByteLength);
    if (pixelRepresentation === 1) {
      // signed
      for (let i = 0; i < pixelCount; i++) {
        result[i] = view.getInt16(i * 2, true) * slope + intercept;
      }
    } else {
      // unsigned
      for (let i = 0; i < pixelCount; i++) {
        result[i] = view.getUint16(i * 2, true) * slope + intercept;
      }
    }
  } else if (bitsAllocated === 32) {
    const view = new DataView(byteArray.buffer, byteArray.byteOffset + offset, frameByteLength);
    for (let i = 0; i < pixelCount; i++) {
      result[i] = view.getInt32(i * 2, true) * slope + intercept;
    }
  }

  return result;
}

// ─── JPEG Baseline (native browser decode) ────────────────────────────────────

/**
 * Decode JPEG Baseline frames using the browser's native Image/Canvas APIs.
 * This works without any extra WASM — the browser handles it.
 */
async function decodeJpegBaseline(
  frameBytes: Uint8Array,
  tags: DicomTag
): Promise<Float32Array> {
  const { rows, cols, rescaleSlope, rescaleIntercept } = tags;
  const pixelCount = rows * cols;

  return new Promise<Float32Array>((resolve, reject) => {
    const blob = new Blob([frameBytes], { type: "image/jpeg" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = cols;
        canvas.height = rows;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0, cols, rows);
        const imageData = ctx.getImageData(0, 0, cols, rows);
        const data = imageData.data; // RGBA
        const result = new Float32Array(pixelCount);
        const slope = rescaleSlope || 1;
        const intercept = rescaleIntercept || 0;
        for (let i = 0; i < pixelCount; i++) {
          // Use red channel (grayscale JPEG — R=G=B)
          result[i] = data[i * 4] * slope + intercept;
        }
        resolve(result);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("JPEG baseline decode failed"));
    };
    img.src = url;
  });
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function getPixelMinMax(pixels: Float32Array): { min: number; max: number } {
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] < min) min = pixels[i];
    if (pixels[i] > max) max = pixels[i];
  }
  return { min: isFinite(min) ? min : 0, max: isFinite(max) ? max : 255 };
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Parse a single DICOM file (ArrayBuffer).
 * If the file is multi-frame, returns one DicomSlice per frame.
 * Otherwise returns a single DicomSlice.
 *
 * Now async to support WASM codec decoding.
 */
export async function parseDicomFile(buffer: ArrayBuffer): Promise<DicomSlice[]> {
  const byteArray = new Uint8Array(buffer);
  const ds = dicomParser.parseDicom(byteArray);
  const tags = readTags(ds);
  const numFrames = Math.max(1, tags.numberOfFrames);
  const slices: DicomSlice[] = [];

  for (let f = 0; f < numFrames; f++) {
    const pixels = await extractPixels(ds, tags, f);
    const { min, max } = getPixelMinMax(pixels);
    slices.push({
      index: f,
      instanceNumber: numFrames > 1 ? f + 1 : tags.instanceNumber,
      tags,
      pixels,
      rows: tags.rows,
      cols: tags.cols,
      pixelMin: min,
      pixelMax: max,
    });
  }
  return slices;
}

/**
 * Build a DicomSeries from an array of Files (one .dcm per slice,
 * OR a single multi-frame .dcm).
 */
export async function loadDicomSeries(files: File[]): Promise<DicomSeries> {
  // Sort by filename as a first-pass ordering heuristic
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const allSlices: DicomSlice[] = [];

  for (const file of sorted) {
    const buffer = await file.arrayBuffer();
    try {
      const slices = await parseDicomFile(buffer);
      allSlices.push(...slices);
    } catch (err) {
      console.warn(`[dicomLoader] skipping ${file.name}:`, err);
    }
  }

  if (allSlices.length === 0) {
    throw new Error("No valid DICOM frames found in the uploaded files.");
  }

  // Sort slices by instanceNumber for correct anatomical order
  allSlices.sort((a, b) => a.instanceNumber - b.instanceNumber);
  allSlices.forEach((s, i) => { s.index = i; });

  // Auto-derive window center/width from overall pixel range if not in tags
  const tags = { ...allSlices[0].tags };
  if (!tags.windowCenter && !tags.windowWidth) {
    const allMin = Math.min(...allSlices.map((s) => s.pixelMin));
    const allMax = Math.max(...allSlices.map((s) => s.pixelMax));
    tags.windowWidth = allMax - allMin || 256;
    tags.windowCenter = allMin + tags.windowWidth / 2;
  }

  return {
    slices: allSlices,
    tags,
    isMultiFrame: files.length === 1 && allSlices.length > 1,
  };
}

// ─── Render helpers ───────────────────────────────────────────────────────────

/**
 * Render a DicomSlice onto a canvas context, applying windowing + colormap.
 * The output is always drawn at (0, 0) fitting the canvas size.
 */
export type Colormap = "grayscale" | "hot" | "cool" | "spectrum";

export function renderDicomSlice(
  ctx: CanvasRenderingContext2D,
  slice: DicomSlice,
  windowCenter: number,
  windowWidth: number,
  colormap: Colormap = "grayscale"
) {
  const { rows, cols, pixels } = slice;
  const canvasW = ctx.canvas.width;
  const canvasH = ctx.canvas.height;

  // Create an offscreen ImageData at native resolution
  const offscreen = document.createElement("canvas");
  offscreen.width = cols;
  offscreen.height = rows;
  const offCtx = offscreen.getContext("2d")!;
  const imgData = offCtx.createImageData(cols, rows);
  const data = imgData.data;

  const lower = windowCenter - windowWidth / 2;
  const upper = windowCenter + windowWidth / 2;
  const range = upper - lower || 1;

  for (let i = 0; i < pixels.length; i++) {
    let v = (pixels[i] - lower) / range;
    v = v < 0 ? 0 : v > 1 ? 1 : v; // clamp
    const mapped = Math.round(v * 255);

    let r = mapped, g = mapped, b = mapped;

    if (colormap === "hot") {
      r = Math.min(255, Math.round(v * 3 * 255));
      g = Math.min(255, Math.max(0, Math.round((v * 3 - 1) * 255)));
      b = Math.min(255, Math.max(0, Math.round((v * 3 - 2) * 255)));
    } else if (colormap === "cool") {
      r = mapped;
      g = 255 - mapped;
      b = 255;
    } else if (colormap === "spectrum") {
      if (v < 0.25) { r = 0; g = Math.round(v * 4 * 255); b = 255; }
      else if (v < 0.5) { r = 0; g = 255; b = Math.round((0.5 - v) * 4 * 255); }
      else if (v < 0.75) { r = Math.round((v - 0.5) * 4 * 255); g = 255; b = 0; }
      else { r = 255; g = Math.round((1 - v) * 4 * 255); b = 0; }
    }

    const p = i * 4;
    data[p] = r;
    data[p + 1] = g;
    data[p + 2] = b;
    data[p + 3] = 255;
  }

  offCtx.putImageData(imgData, 0, 0);

  // Scale to canvas size
  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.drawImage(offscreen, 0, 0, canvasW, canvasH);
}

/**
 * Format a DICOM date string "YYYYMMDD" → "YYYY-MM-DD"
 */
export function formatDicomDate(d: string): string {
  if (!d || d.length !== 8) return d;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
}
