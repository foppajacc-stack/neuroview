import { useState, useRef, useEffect, useCallback, useDeferredValue } from "react";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Contrast, Grid, ChevronLeft, ChevronRight, Play, Pause, Upload,
  AlertTriangle, Brain, Activity, Crosshair, Ruler, Square, ZoomIn,
  Info, Eye, EyeOff, FolderOpen, X, FileImage, Loader2, RotateCcw,
  FlipHorizontal2, FlipVertical2, Columns2, Link, Link2Off, SplitSquareHorizontal,
} from "lucide-react";
import {
  generateBrainSlice, detectAnomalies,
  type AnomalyResult,
} from "@/lib/mriUtils";
import {
  loadDicomSeries, renderDicomSlice, formatDicomDate,
  type DicomSeries, type DicomSlice, type Colormap,
} from "@/lib/dicomLoader";

// ─── Constants ────────────────────────────────────────────────────────────────
const DEMO_SLICES = 36;
const CANVAS_SIZE = 512;
const THUMB_SIZE = 64;

type Plane = "axial" | "coronal" | "sagittal";
type ViewLayout = "1x1" | "1x2" | "2x2";
type Tool = "pan" | "zoom" | "window" | "measure" | "annotate";

interface ViewportState {
  plane: Plane;
  sliceIndex: number;
  zoom: number;
  panX: number;
  panY: number;
  windowCenter: number;
  windowWidth: number;
  flipH: boolean;
  flipV: boolean;
  rotate: number; // 0 | 90 | 180 | 270
}

const severityColor: Record<string, string> = {
  low: "text-yellow-400 border-yellow-400/40 bg-yellow-400/10",
  moderate: "text-orange-400 border-orange-400/40 bg-orange-400/10",
  high: "text-red-400 border-red-400/40 bg-red-400/10",
};

// ─── DicomDropZone ─────────────────────────────────────────────────────────────
function DicomDropZone({ onLoad, compact = false }: { onLoad: (series: DicomSeries) => void; compact?: boolean }) {
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(async (files: FileList | File[]) => {
    const arr = Array.from(files).filter(
      (f) => f.name.match(/\.dcm$/i) || f.type === "application/dicom" || f.name.match(/\.ima$/i) || !f.name.includes(".")
    );
    if (arr.length === 0) {
      setError("No DICOM files found.");
      return;
    }
    setLoading(true);
    setError(null);
    setProgress(`Parsing ${arr.length} file${arr.length > 1 ? "s" : ""}…`);
    try {
      const series = await loadDicomSeries(arr);
      setProgress(`Loaded ${series.slices.length} slice${series.slices.length > 1 ? "s" : ""}`);
      onLoad(series);
    } catch (e: any) {
      setError(e?.message ?? "Failed to parse DICOM files.");
    } finally {
      setLoading(false);
    }
  }, [onLoad]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const items = e.dataTransfer.items;
    const files: File[] = [];
    const processEntry = (entry: FileSystemEntry): Promise<void> => {
      if (entry.isFile) {
        return new Promise((res) => {
          (entry as FileSystemFileEntry).file((f) => { files.push(f); res(); });
        });
      } else if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        return new Promise((res) => {
          reader.readEntries(async (entries) => {
            await Promise.all(entries.map(processEntry));
            res();
          });
        });
      }
      return Promise.resolve();
    };
    const promises: Promise<void>[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry();
      if (entry) promises.push(processEntry(entry));
    }
    Promise.all(promises).then(() => {
      if (files.length > 0) handleFiles(files);
      else handleFiles(e.dataTransfer.files);
    });
  }, [handleFiles]);

  if (compact) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#080b0f]">
        <div className="w-full px-4">
          <div
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            className={`
              relative rounded-lg border-2 border-dashed cursor-pointer transition-all p-6
              flex flex-col items-center gap-3 select-none
              ${isDragging ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/50"}
            `}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".dcm,.ima,application/dicom"
              className="hidden"
              onChange={(e) => e.target.files && handleFiles(e.target.files)}
            />
            {loading ? (
              <>
                <Loader2 className="w-8 h-8 text-primary animate-spin" />
                <p className="text-xs text-muted-foreground">{progress}</p>
              </>
            ) : (
              <>
                <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center">
                  <FileImage className="w-5 h-5 text-primary" />
                </div>
                <div className="text-center">
                  <p className="text-xs font-medium text-foreground">Drop DICOM files</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">or click to browse</p>
                </div>
              </>
            )}
          </div>
          {error && (
            <div className="mt-2 p-2 rounded bg-destructive/10 border border-destructive/30 text-destructive text-[11px] flex items-start gap-1.5">
              <AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" />
              {error}
            </div>
          )}
          <button
            className="mt-3 w-full py-2 rounded border border-border bg-card hover:bg-accent text-xs text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => onLoad(null as any)}
          >
            Use demo scan
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[#080b0f] z-10">
      <div className="w-full max-w-lg mx-4">
        <div className="flex items-center gap-3 mb-8">
          <svg width="32" height="32" viewBox="0 0 28 28" fill="none">
            <circle cx="14" cy="14" r="13" stroke="hsl(191 90% 50%)" strokeWidth="1.5" fill="none" />
            <ellipse cx="14" cy="14" rx="5" ry="9" stroke="hsl(191 90% 50%)" strokeWidth="1.2" fill="none" />
            <ellipse cx="14" cy="14" rx="9" ry="5" stroke="hsl(191 90% 50% / 0.5)" strokeWidth="1" fill="none" />
            <circle cx="14" cy="14" r="2" fill="hsl(191 90% 50%)" />
          </svg>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-white">NeuroView</h1>
            <p className="text-xs text-muted-foreground font-mono">MRI Brain Analysis</p>
          </div>
        </div>
        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          data-testid="dicom-dropzone"
          className={`
            relative rounded-xl border-2 border-dashed cursor-pointer transition-all duration-200 p-10
            flex flex-col items-center gap-4 select-none
            ${isDragging ? "border-primary bg-primary/10 scale-[1.01]" : "border-border bg-card hover:border-primary/50 hover:bg-card/80"}
          `}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".dcm,.ima,application/dicom"
            className="hidden"
            onChange={(e) => e.target.files && handleFiles(e.target.files)}
            data-testid="dicom-file-input"
          />
          {loading ? (
            <>
              <Loader2 className="w-10 h-10 text-primary animate-spin" />
              <p className="text-sm text-muted-foreground">{progress}</p>
            </>
          ) : (
            <>
              <div className="w-16 h-16 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center">
                <FileImage className="w-7 h-7 text-primary" />
              </div>
              <div className="text-center">
                <p className="text-sm font-medium text-foreground mb-1">Drop DICOM files here</p>
                <p className="text-xs text-muted-foreground">.dcm files or a folder of slices — or click to browse</p>
              </div>
              <div className="flex gap-2 mt-1">
                <Button size="sm" variant="default" className="gap-1.5 text-xs h-8" data-testid="btn-browse-files">
                  <FolderOpen className="w-3.5 h-3.5" />
                  Browse files
                </Button>
              </div>
            </>
          )}
        </div>
        {error && (
          <div className="mt-3 p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
            {error}
          </div>
        )}
        <div className="mt-4 flex items-center gap-3">
          <div className="flex-1 h-px bg-border" />
          <span className="text-xs text-muted-foreground">or</span>
          <div className="flex-1 h-px bg-border" />
        </div>
        <button
          className="mt-3 w-full py-2.5 rounded-lg border border-border bg-card hover:bg-accent text-sm text-muted-foreground hover:text-foreground transition-colors"
          onClick={() => onLoad(null as any)}
          data-testid="btn-demo-mode"
        >
          Open demo scan
        </button>
        <p className="mt-4 text-center text-[11px] text-muted-foreground/60">
          All processing is local — files are never uploaded to any server.
        </p>
      </div>
    </div>
  );
}

// ─── ScanViewport ─────────────────────────────────────────────────────────────
function ScanViewport({
  plane, sliceIndex, windowCenter, windowWidth, zoom,
  colormap, showOverlay, showAnomalies, anomalies, isActive,
  onActivate, onSliceChange, onWindowChange, activeTool,
  totalSlices, dicomSlice, seriesInfo, flipH, flipV, rotate,
  label,
}: {
  plane: Plane;
  sliceIndex: number;
  windowCenter: number;
  windowWidth: number;
  zoom: number;
  colormap: Colormap;
  showOverlay: boolean;
  showAnomalies: boolean;
  anomalies: AnomalyResult[];
  isActive: boolean;
  onActivate: () => void;
  onSliceChange: (idx: number) => void;
  onWindowChange: (center: number, width: number) => void;
  activeTool: Tool;
  totalSlices: number;
  dicomSlice: DicomSlice | null;
  seriesInfo: { patient: string; modality: string; date: string; field: string };
  flipH: boolean;
  flipV: boolean;
  rotate: number;
  label?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; startCenter: number; startWidth: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.translate(CANVAS_SIZE / 2, CANVAS_SIZE / 2);
    ctx.rotate((rotate * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.translate(-CANVAS_SIZE / 2, -CANVAS_SIZE / 2);

    if (dicomSlice) {
      renderDicomSlice(ctx, dicomSlice, windowCenter, windowWidth, colormap);
    } else {
      generateBrainSlice(ctx, CANVAS_SIZE, CANVAS_SIZE, sliceIndex, totalSlices, plane);
      const imageData = ctx.getImageData(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      const src = new Uint8ClampedArray(imageData.data);
      const lower = windowCenter - windowWidth / 2;
      const upper = windowCenter + windowWidth / 2;
      for (let i = 0; i < src.length; i += 4) {
        const raw = src[i];
        let mapped = raw <= lower ? 0 : raw >= upper ? 255 : Math.round(((raw - lower) / (windowWidth || 1)) * 255);
        let r = mapped, g = mapped, b = mapped;
        if (colormap === "hot") {
          r = Math.min(255, Math.round((mapped / 255) * 3 * 255));
          g = Math.min(255, Math.max(0, Math.round(((mapped / 255) * 3 - 1) * 255)));
          b = Math.min(255, Math.max(0, Math.round(((mapped / 255) * 3 - 2) * 255)));
        } else if (colormap === "cool") { r = mapped; g = 255 - mapped; b = 255; }
        else if (colormap === "spectrum") {
          const v = mapped / 255;
          if (v < 0.25) { r = 0; g = Math.round(v * 4 * 255); b = 255; }
          else if (v < 0.5) { r = 0; g = 255; b = Math.round((0.5 - v) * 4 * 255); }
          else if (v < 0.75) { r = Math.round((v - 0.5) * 4 * 255); g = 255; b = 0; }
          else { r = 255; g = Math.round((1 - v) * 4 * 255); b = 0; }
        }
        imageData.data[i] = r; imageData.data[i + 1] = g;
        imageData.data[i + 2] = b; imageData.data[i + 3] = 255;
      }
      ctx.putImageData(imageData, 0, 0);
    }

    ctx.restore();

    if (isActive) {
      ctx.strokeStyle = "rgba(0, 220, 220, 0.4)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(CANVAS_SIZE / 2, 0); ctx.lineTo(CANVAS_SIZE / 2, CANVAS_SIZE); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, CANVAS_SIZE / 2); ctx.lineTo(CANVAS_SIZE, CANVAS_SIZE / 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    if (showAnomalies) {
      for (const anomaly of anomalies) {
        if (!anomaly.bbox) continue;
        const { x, y, w, h } = anomaly.bbox;
        const color = anomaly.severity === "high" ? "#f87171" : anomaly.severity === "moderate" ? "#fb923c" : "#facc15";
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash([5, 3]);
        ctx.strokeRect(x * CANVAS_SIZE, y * CANVAS_SIZE, w * CANVAS_SIZE, h * CANVAS_SIZE);
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.font = "bold 11px 'IBM Plex Mono', monospace";
        ctx.fillText(`${Math.round(anomaly.confidence * 100)}%`, x * CANVAS_SIZE + 4, y * CANVAS_SIZE - 4);
      }
    }
  }, [sliceIndex, windowCenter, windowWidth, colormap, isActive, showAnomalies, anomalies, plane, dicomSlice, totalSlices, flipH, flipV, rotate]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    onSliceChange(Math.max(0, Math.min(totalSlices - 1, sliceIndex + (e.deltaY > 0 ? 1 : -1))));
  }, [sliceIndex, onSliceChange, totalSlices]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    onActivate();
    if (activeTool === "window") {
      dragRef.current = { startX: e.clientX, startY: e.clientY, startCenter: windowCenter, startWidth: windowWidth };
    }
  }, [activeTool, windowCenter, windowWidth, onActivate]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragRef.current || activeTool !== "window") return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const range = dicomSlice ? (dicomSlice.pixelMax - dicomSlice.pixelMin) : 255;
    onWindowChange(
      dragRef.current.startCenter + dx * (range / 500),
      Math.max(1, dragRef.current.startWidth + dy * (range / 200))
    );
  }, [activeTool, onWindowChange, dicomSlice]);

  const handleMouseUp = useCallback(() => { dragRef.current = null; }, []);

  const planeLabel = plane === "axial" ? "AX" : plane === "coronal" ? "COR" : "SAG";
  const planeColor = plane === "axial" ? "#22d3ee" : plane === "coronal" ? "#a78bfa" : "#86efac";

  return (
    <div
      onClick={onActivate}
      className={`relative bg-black overflow-hidden group ${isActive ? "scan-active-glow" : "scan-glow"} rounded`}
      style={{ aspectRatio: "1 / 1" }}
    >
      <canvas
        ref={canvasRef}
        width={CANVAS_SIZE}
        height={CANVAS_SIZE}
        className="w-full h-full crosshair-cursor select-none"
        style={{ transform: `scale(${zoom})`, transformOrigin: "center" }}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        data-testid={`viewport-canvas-${plane}`}
      />

      {/* Series label badge — top left in compare mode */}
      {label && (
        <div className="absolute top-2 left-2 z-10">
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold font-mono bg-primary/80 text-black tracking-wider">
            {label}
          </span>
        </div>
      )}

      {showOverlay && (
        <>
          <div className={`dicom-overlay absolute text-white/70 space-y-0.5 pointer-events-none ${label ? "top-7 left-2" : "top-2 left-2"}`}>
            <div>{seriesInfo.patient}</div>
            <div>{seriesInfo.modality}</div>
            <div>{seriesInfo.date}</div>
          </div>
          <div className="dicom-overlay absolute top-2 right-2 text-white/70 text-right space-y-0.5 pointer-events-none">
            <div>S:{sliceIndex + 1}/{totalSlices}</div>
            <div>WC:{Math.round(windowCenter)} WW:{Math.round(windowWidth)}</div>
            {seriesInfo.field && <div>{seriesInfo.field}</div>}
          </div>
          <div className="dicom-overlay absolute bottom-2 left-2 text-white/40 pointer-events-none">R</div>
          <div className="dicom-overlay absolute bottom-2 right-2 text-white/40 pointer-events-none">L</div>
        </>
      )}

      <div
        className="absolute bottom-2 left-1/2 -translate-x-1/2 dicom-overlay font-bold pointer-events-none"
        style={{ color: dicomSlice ? "#22d3ee" : planeColor }}
      >
        {dicomSlice ? `DCM` : planeLabel}
      </div>

      {showAnomalies && anomalies.length > 0 && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2">
          <Badge className="bg-red-500/90 text-white text-[10px] px-1.5 py-0 anomaly-pulse">
            {anomalies.length} finding{anomalies.length > 1 ? "s" : ""}
          </Badge>
        </div>
      )}

      <button
        className="absolute left-1 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded bg-black/40 text-white/60 hover:text-white hover:bg-black/70 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={(e) => { e.stopPropagation(); onSliceChange(Math.max(0, sliceIndex - 1)); }}
      >
        <ChevronLeft className="w-3 h-3" />
      </button>
      <button
        className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded bg-black/40 text-white/60 hover:text-white hover:bg-black/70 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={(e) => { e.stopPropagation(); onSliceChange(Math.min(totalSlices - 1, sliceIndex + 1)); }}
      >
        <ChevronRight className="w-3 h-3" />
      </button>
    </div>
  );
}

// ─── FilmStrip ─────────────────────────────────────────────────────────────────
function FilmStrip({
  sliceIndex, plane, onSelect,
  dicomSlices, windowCenter, windowWidth, colormap,
}: {
  sliceIndex: number;
  plane: Plane;
  onSelect: (i: number) => void;
  dicomSlices: DicomSlice[] | null;
  windowCenter: number;
  windowWidth: number;
  colormap: Colormap;
}) {
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const count = dicomSlices ? dicomSlices.length : DEMO_SLICES;

  useEffect(() => {
    canvasRefs.current.forEach((canvas, i) => {
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      if (dicomSlices) {
        if (dicomSlices[i]) renderDicomSlice(ctx, dicomSlices[i], windowCenter, windowWidth, colormap);
      } else {
        generateBrainSlice(ctx, THUMB_SIZE, THUMB_SIZE, i, DEMO_SLICES, plane);
      }
    });
  }, [dicomSlices, plane, windowCenter, windowWidth, colormap]);

  return (
    <div className="flex flex-col gap-1 overflow-y-auto h-full pr-0.5" style={{ scrollbarWidth: "thin" }}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className={`filmstrip-item relative cursor-pointer rounded border flex-shrink-0 ${i === sliceIndex ? "border-cyan-400 active" : "border-border hover:border-muted-foreground"}`}
          onClick={() => onSelect(i)}
          data-testid={`filmstrip-slice-${i}`}
        >
          <canvas
            ref={(el) => { canvasRefs.current[i] = el; }}
            width={THUMB_SIZE}
            height={THUMB_SIZE}
            className="w-full rounded block"
          />
          <div className="absolute bottom-0 right-0 text-[9px] font-mono text-white/50 px-0.5">{i + 1}</div>
        </div>
      ))}
    </div>
  );
}

// ─── ComparePanel ─────────────────────────────────────────────────────────────
// Self-contained panel for compare mode — owns its own DICOM series, viewport, and filmstrip
interface ComparePanelState {
  series: DicomSeries | null;
  isDicom: boolean;
  sliceIndex: number;
  windowCenter: number;
  windowWidth: number;
  zoom: number;
  flipH: boolean;
  flipV: boolean;
  rotate: number;
  showUpload: boolean;
  isPlaying: boolean;
}

function makeDefaultPanel(demo: boolean = false): ComparePanelState {
  return {
    series: null,
    isDicom: false,
    sliceIndex: 18,
    windowCenter: 128,
    windowWidth: 200,
    zoom: 1,
    flipH: false,
    flipV: false,
    rotate: 0,
    showUpload: true,
    isPlaying: false,
  };
}

function ComparePanel({
  panelKey,
  label,
  state,
  onChange,
  syncSlice,
  onSyncSlice,
  colormap,
  showOverlay,
  activeTool,
}: {
  panelKey: "A" | "B";
  label: string;
  state: ComparePanelState;
  onChange: (updates: Partial<ComparePanelState>) => void;
  syncSlice: number | null; // if not null, external sync is driving slice
  onSyncSlice: (idx: number) => void;
  colormap: Colormap;
  showOverlay: boolean;
  activeTool: Tool;
}) {
  const totalSlices = state.isDicom && state.series ? state.series.slices.length : DEMO_SLICES;
  const playRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const handleLoad = useCallback((series: DicomSeries | null) => {
    if (series) {
      const wc = series.tags.windowCenter || ((series.slices[0]?.pixelMin ?? 0) + (series.slices[0]?.pixelMax ?? 255)) / 2;
      const ww = series.tags.windowWidth || ((series.slices[0]?.pixelMax ?? 255) - (series.slices[0]?.pixelMin ?? 0)) || 256;
      const mid = Math.floor(series.slices.length / 2);
      onChange({ series, isDicom: true, showUpload: false, sliceIndex: mid, windowCenter: wc, windowWidth: ww });
    } else {
      onChange({ series: null, isDicom: false, showUpload: false, sliceIndex: 18, windowCenter: 128, windowWidth: 200 });
    }
  }, [onChange]);

  // Cine
  useEffect(() => {
    if (state.isPlaying) {
      playRef.current = setInterval(() => {
        onChange({ sliceIndex: ((state.sliceIndex + 1) % totalSlices) });
      }, 120);
    } else {
      if (playRef.current) clearInterval(playRef.current);
    }
    return () => { if (playRef.current) clearInterval(playRef.current); };
  }, [state.isPlaying, state.sliceIndex, totalSlices]);

  const effectiveSlice = syncSlice !== null ? Math.min(syncSlice, totalSlices - 1) : state.sliceIndex;

  const seriesInfo = state.isDicom && state.series ? {
    patient: state.series.tags.patientName || "Anonymous",
    modality: [state.series.tags.modality, state.series.tags.seriesDescription].filter(Boolean).join(" · "),
    date: formatDicomDate(state.series.tags.studyDate),
    field: state.series.tags.magneticFieldStrength ? `${state.series.tags.magneticFieldStrength}T` : "",
  } : {
    patient: "Anonymous",
    modality: "MRI T1 MPRAGE",
    date: "Demo",
    field: "3.0T",
  };

  const dicomSlice = state.isDicom && state.series ? (state.series.slices[effectiveSlice] ?? null) : null;

  const pixelMin = state.isDicom && state.series ? Math.min(...state.series.slices.slice(0, 5).map((s) => s.pixelMin)) : 0;
  const pixelMax = state.isDicom && state.series ? Math.max(...state.series.slices.slice(0, 5).map((s) => s.pixelMax)) : 255;
  const wcMin = state.isDicom ? pixelMin : 0;
  const wcMax = state.isDicom ? pixelMax : 255;
  const wwMax = state.isDicom ? Math.max(1, pixelMax - pixelMin) : 500;

  return (
    <div className="flex flex-col flex-1 min-w-0 border-border overflow-hidden relative">
      {/* Panel header */}
      <div className="flex items-center gap-2 px-2 py-1.5 border-b border-border bg-card flex-shrink-0">
        <span
          className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold font-mono tracking-wider"
          style={{ background: panelKey === "A" ? "hsl(191 90% 50% / 0.2)" : "hsl(262 83% 58% / 0.2)", color: panelKey === "A" ? "hsl(191 90% 60%)" : "hsl(262 83% 75%)" }}
        >
          {label}
        </span>
        {state.isDicom && state.series ? (
          <span className="text-[11px] font-mono text-muted-foreground truncate">
            {state.series.tags.patientName || "Anonymous"} · {state.series.slices.length}sl
          </span>
        ) : state.showUpload ? null : (
          <span className="text-[11px] font-mono text-muted-foreground">Demo</span>
        )}
        <div className="flex-1" />
        {!state.showUpload && (
          <button
            onClick={() => onChange({ showUpload: true })}
            className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
            title="Load different series"
          >
            <Upload className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Upload overlay */}
        {state.showUpload && (
          <DicomDropZone onLoad={handleLoad} compact />
        )}

        {/* Filmstrip */}
        {!state.showUpload && (
          <div className="w-[60px] bg-card border-r border-border flex-shrink-0 p-1 overflow-hidden">
            <FilmStrip
              sliceIndex={effectiveSlice}
              plane="axial"
              onSelect={(i) => { onChange({ sliceIndex: i }); onSyncSlice(i); }}
              dicomSlices={state.isDicom && state.series ? state.series.slices : null}
              windowCenter={state.windowCenter}
              windowWidth={state.windowWidth}
              colormap={colormap}
            />
          </div>
        )}

        {/* Main image area */}
        {!state.showUpload && (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Viewport */}
            <div className="flex-1 bg-[#080b0f] p-1 flex items-center justify-center overflow-hidden">
              <div style={{ width: "100%", maxWidth: "100%", aspectRatio: "1/1" }}>
                <ScanViewport
                  plane="axial"
                  sliceIndex={effectiveSlice}
                  windowCenter={state.windowCenter}
                  windowWidth={state.windowWidth}
                  zoom={state.zoom}
                  colormap={colormap}
                  showOverlay={showOverlay}
                  showAnomalies={false}
                  anomalies={[]}
                  isActive={false}
                  onActivate={() => {}}
                  onSliceChange={(i) => { onChange({ sliceIndex: i }); onSyncSlice(i); }}
                  onWindowChange={(c, w) => onChange({ windowCenter: c, windowWidth: w })}
                  activeTool={activeTool}
                  totalSlices={totalSlices}
                  dicomSlice={dicomSlice}
                  seriesInfo={seriesInfo}
                  flipH={state.flipH}
                  flipV={state.flipV}
                  rotate={state.rotate}
                  label={label}
                />
              </div>
            </div>

            {/* Controls strip */}
            <div className="flex-shrink-0 bg-card border-t border-border px-2 py-1.5 space-y-1.5">
              {/* Slice slider */}
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-muted-foreground font-mono w-6 flex-shrink-0">Sl</span>
                <Slider
                  min={0} max={totalSlices - 1} step={1}
                  value={[effectiveSlice]}
                  onValueChange={([v]) => { onChange({ sliceIndex: v }); onSyncSlice(v); }}
                  className="flex-1"
                />
                <span className="text-[10px] font-mono text-primary w-10 text-right flex-shrink-0">
                  {effectiveSlice + 1}/{totalSlices}
                </span>
              </div>
              {/* WC / WW sliders */}
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-muted-foreground font-mono w-6 flex-shrink-0">WC</span>
                <Slider
                  min={wcMin} max={wcMax}
                  step={Math.max(1, Math.round((wcMax - wcMin) / 500))}
                  value={[state.windowCenter]}
                  onValueChange={([v]) => onChange({ windowCenter: v })}
                  className="flex-1"
                />
                <span className="text-[10px] font-mono text-primary w-10 text-right flex-shrink-0">{Math.round(state.windowCenter)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-muted-foreground font-mono w-6 flex-shrink-0">WW</span>
                <Slider
                  min={1} max={wwMax}
                  step={Math.max(1, Math.round(wwMax / 500))}
                  value={[state.windowWidth]}
                  onValueChange={([v]) => onChange({ windowWidth: v })}
                  className="flex-1"
                />
                <span className="text-[10px] font-mono text-primary w-10 text-right flex-shrink-0">{Math.round(state.windowWidth)}</span>
              </div>
              {/* Zoom + transforms */}
              <div className="flex items-center gap-1">
                <button
                  className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                  onClick={() => onChange({ flipH: !state.flipH })}
                  title="Flip H"
                >
                  <FlipHorizontal2 className="w-3 h-3" />
                </button>
                <button
                  className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                  onClick={() => onChange({ flipV: !state.flipV })}
                  title="Flip V"
                >
                  <FlipVertical2 className="w-3 h-3" />
                </button>
                <button
                  className="w-6 h-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                  onClick={() => onChange({ rotate: (state.rotate + 90) % 360 })}
                  title="Rotate 90°"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
                <div className="flex-1" />
                <button
                  className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${state.isPlaying ? "text-primary bg-primary/20" : "text-muted-foreground hover:text-foreground hover:bg-accent"}`}
                  onClick={() => onChange({ isPlaying: !state.isPlaying })}
                  title="Cine play"
                >
                  {state.isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                </button>
                <div className="flex items-center gap-0.5 ml-1">
                  <button
                    className="w-5 h-5 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent"
                    onClick={() => onChange({ zoom: Math.max(0.5, state.zoom - 0.2) })}
                  >
                    <span className="text-[10px] font-mono">−</span>
                  </button>
                  <span className="text-[10px] font-mono text-muted-foreground w-7 text-center">{state.zoom.toFixed(1)}×</span>
                  <button
                    className="w-5 h-5 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent"
                    onClick={() => onChange({ zoom: Math.min(4, state.zoom + 0.2) })}
                  >
                    <span className="text-[10px] font-mono">+</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Series metadata footer */}
      {!state.showUpload && (state.isDicom && state.series) && (
        <div className="flex-shrink-0 bg-card border-t border-border px-2 py-1 grid grid-cols-2 gap-x-3 gap-y-0.5">
          {[
            ["Patient", state.series.tags.patientName || "—"],
            ["Study", formatDicomDate(state.series.tags.studyDate) || "—"],
            ["Modality", state.series.tags.modality || "—"],
            ["Series", state.series.tags.seriesDescription || "—"],
            ["Slices", String(state.series.slices.length)],
            ["Size", state.series.tags.rows ? `${state.series.tags.cols}×${state.series.tags.rows}` : "—"],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between text-[10px] gap-1">
              <span className="text-muted-foreground font-mono">{k}</span>
              <span className="text-foreground font-medium truncate max-w-[80px] text-right">{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function ViewerPage() {
  const [layout, setLayout] = useState<ViewLayout>("2x2");
  const [compareMode, setCompareMode] = useState(false);
  const [activeTool, setActiveTool] = useState<Tool>("window");
  const [colormap, setColormap] = useState<Colormap>("grayscale");
  const [showOverlay, setShowOverlay] = useState(true);
  const [showAnomalies, setShowAnomalies] = useState(true);
  const [showFilmstrip, setShowFilmstrip] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeViewport, setActiveViewport] = useState(0);
  const playRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Compare mode state — two independent panels
  const [syncScroll, setSyncScroll] = useState(true);
  const [panelA, setPanelA] = useState<ComparePanelState>(makeDefaultPanel());
  const [panelB, setPanelB] = useState<ComparePanelState>(makeDefaultPanel());
  // Shared sync slice index
  const [syncSliceIndex, setSyncSliceIndex] = useState(18);

  const updatePanelA = useCallback((u: Partial<ComparePanelState>) => setPanelA((p) => ({ ...p, ...u })), []);
  const updatePanelB = useCallback((u: Partial<ComparePanelState>) => setPanelB((p) => ({ ...p, ...u })), []);

  // When a panel scrolls and sync is on, propagate to both
  const handleSyncA = useCallback((idx: number) => {
    if (syncScroll) setSyncSliceIndex(idx);
  }, [syncScroll]);
  const handleSyncB = useCallback((idx: number) => {
    if (syncScroll) setSyncSliceIndex(idx);
  }, [syncScroll]);

  // DICOM state
  const [dicomSeries, setDicomSeries] = useState<DicomSeries | null>(null);
  const [showUpload, setShowUpload] = useState(true);

  const isDicom = dicomSeries !== null;
  const totalSlices = isDicom ? dicomSeries.slices.length : DEMO_SLICES;

  const [viewports, setViewports] = useState<ViewportState[]>([
    { plane: "axial", sliceIndex: 18, zoom: 1, panX: 0, panY: 0, windowCenter: 128, windowWidth: 200, flipH: false, flipV: false, rotate: 0 },
    { plane: "coronal", sliceIndex: 18, zoom: 1, panX: 0, panY: 0, windowCenter: 128, windowWidth: 200, flipH: false, flipV: false, rotate: 0 },
    { plane: "sagittal", sliceIndex: 18, zoom: 1, panX: 0, panY: 0, windowCenter: 128, windowWidth: 200, flipH: false, flipV: false, rotate: 0 },
    { plane: "axial", sliceIndex: 10, zoom: 1, panX: 0, panY: 0, windowCenter: 128, windowWidth: 200, flipH: false, flipV: false, rotate: 0 },
  ]);

  const activeVP = viewports[activeViewport];

  const handleDicomLoad = useCallback((series: DicomSeries | null) => {
    setDicomSeries(series);
    setShowUpload(false);
    if (series) {
      const wc = series.tags.windowCenter || ((series.slices[0]?.pixelMin ?? 0) + (series.slices[0]?.pixelMax ?? 255)) / 2;
      const ww = series.tags.windowWidth || ((series.slices[0]?.pixelMax ?? 255) - (series.slices[0]?.pixelMin ?? 0)) || 256;
      const mid = Math.floor(series.slices.length / 2);
      setViewports([
        { plane: "axial", sliceIndex: mid, zoom: 1, panX: 0, panY: 0, windowCenter: wc, windowWidth: ww, flipH: false, flipV: false, rotate: 0 },
        { plane: "axial", sliceIndex: Math.max(0, mid - 5), zoom: 1, panX: 0, panY: 0, windowCenter: wc, windowWidth: ww, flipH: false, flipV: false, rotate: 0 },
        { plane: "axial", sliceIndex: Math.min(series.slices.length - 1, mid + 5), zoom: 1, panX: 0, panY: 0, windowCenter: wc, windowWidth: ww, flipH: false, flipV: false, rotate: 0 },
        { plane: "axial", sliceIndex: Math.min(series.slices.length - 1, mid + 10), zoom: 1, panX: 0, panY: 0, windowCenter: wc, windowWidth: ww, flipH: false, flipV: false, rotate: 0 },
      ]);
    } else {
      setViewports([
        { plane: "axial", sliceIndex: 18, zoom: 1, panX: 0, panY: 0, windowCenter: 128, windowWidth: 200, flipH: false, flipV: false, rotate: 0 },
        { plane: "coronal", sliceIndex: 18, zoom: 1, panX: 0, panY: 0, windowCenter: 128, windowWidth: 200, flipH: false, flipV: false, rotate: 0 },
        { plane: "sagittal", sliceIndex: 18, zoom: 1, panX: 0, panY: 0, windowCenter: 128, windowWidth: 200, flipH: false, flipV: false, rotate: 0 },
        { plane: "axial", sliceIndex: 10, zoom: 1, panX: 0, panY: 0, windowCenter: 128, windowWidth: 200, flipH: false, flipV: false, rotate: 0 },
      ]);
    }
  }, []);

  const updateViewport = useCallback((idx: number, updates: Partial<ViewportState>) => {
    setViewports((vps) => vps.map((vp, i) => i === idx ? { ...vp, ...updates } : vp));
  }, []);
  const updateActive = useCallback((updates: Partial<ViewportState>) => updateViewport(activeViewport, updates), [updateViewport, activeViewport]);

  const syncWindowAll = useCallback((center: number, width: number) => {
    setViewports((vps) => vps.map((vp) => ({ ...vp, windowCenter: center, windowWidth: width })));
  }, []);

  useEffect(() => {
    if (isPlaying) {
      playRef.current = setInterval(() => {
        setViewports((vps) => {
          const updated = [...vps];
          updated[activeViewport] = {
            ...updated[activeViewport],
            sliceIndex: (updated[activeViewport].sliceIndex + 1) % totalSlices,
          };
          return updated;
        });
      }, 120);
    } else {
      if (playRef.current) clearInterval(playRef.current);
    }
    return () => { if (playRef.current) clearInterval(playRef.current); };
  }, [isPlaying, activeViewport, totalSlices]);

  const visibleViewports = layout === "1x1" ? 1 : layout === "1x2" ? 2 : 4;
  const gridClass = layout === "1x1" ? "grid-cols-1 grid-rows-1" : layout === "1x2" ? "grid-cols-2 grid-rows-1" : "grid-cols-2 grid-rows-2";

  const tools: { id: Tool; icon: any; label: string }[] = [
    { id: "pan", icon: Crosshair, label: "Pan" },
    { id: "zoom", icon: ZoomIn, label: "Zoom" },
    { id: "window", icon: Contrast, label: "Windowing (drag)" },
    { id: "measure", icon: Ruler, label: "Measure" },
    { id: "annotate", icon: Square, label: "Annotate" },
  ];

  const anomalies = isDicom ? [] : detectAnomalies(activeVP.sliceIndex, DEMO_SLICES);
  const allAnomalies = viewports.map((vp) => isDicom ? [] : detectAnomalies(vp.sliceIndex, DEMO_SLICES));
  const severityCounts = { low: 0, moderate: 0, high: 0 };
  allAnomalies.flat().forEach((a) => { severityCounts[a.severity]++; });

  const seriesInfo = isDicom ? {
    patient: dicomSeries.tags.patientName || "Anonymous",
    modality: [dicomSeries.tags.modality, dicomSeries.tags.seriesDescription].filter(Boolean).join(" · "),
    date: formatDicomDate(dicomSeries.tags.studyDate),
    field: dicomSeries.tags.magneticFieldStrength ? `${dicomSeries.tags.magneticFieldStrength}T` : "",
  } : {
    patient: "Anonymous",
    modality: "MRI T1 MPRAGE",
    date: "Demo",
    field: "3.0T",
  };

  const pixelMin = isDicom ? Math.min(...dicomSeries.slices.slice(0, 5).map((s) => s.pixelMin)) : 0;
  const pixelMax = isDicom ? Math.max(...dicomSeries.slices.slice(0, 5).map((s) => s.pixelMax)) : 255;
  const wcMin = isDicom ? pixelMin : 0;
  const wcMax = isDicom ? pixelMax : 255;
  const wwMax = isDicom ? Math.max(1, pixelMax - pixelMin) : 500;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden dark" style={{ fontFamily: "'IBM Plex Sans', sans-serif" }}>

      {/* LEFT SIDEBAR */}
      <aside className="w-14 flex flex-col items-center py-3 gap-2 bg-card border-r border-border flex-shrink-0 z-20">
        <div className="mb-2">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-label="NeuroView">
            <circle cx="14" cy="14" r="13" stroke="hsl(191 90% 50%)" strokeWidth="1.5" fill="none" />
            <ellipse cx="14" cy="14" rx="5" ry="9" stroke="hsl(191 90% 50%)" strokeWidth="1.2" fill="none" />
            <ellipse cx="14" cy="14" rx="9" ry="5" stroke="hsl(191 90% 50% / 0.5)" strokeWidth="1" fill="none" />
            <circle cx="14" cy="14" r="2" fill="hsl(191 90% 50%)" />
          </svg>
        </div>

        <div className="w-8 h-px bg-border" />

        {tools.map(({ id, icon: Icon, label }) => (
          <Tooltip key={id}>
            <TooltipTrigger asChild>
              <button
                onClick={() => setActiveTool(id)}
                data-testid={`tool-${id}`}
                className={`w-9 h-9 flex items-center justify-center rounded transition-colors ${
                  activeTool === id ? "bg-primary/20 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">{label}</TooltipContent>
          </Tooltip>
        ))}

        <div className="w-8 h-px bg-border mt-1" />

        {/* Layout buttons — hidden in compare mode */}
        {!compareMode && (["1x1", "1x2", "2x2"] as ViewLayout[]).map((l) => (
          <Tooltip key={l}>
            <TooltipTrigger asChild>
              <button
                onClick={() => setLayout(l)}
                data-testid={`layout-${l}`}
                className={`w-9 h-9 flex items-center justify-center rounded text-xs font-mono transition-colors ${
                  layout === l ? "bg-primary/20 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                }`}
              >{l}</button>
            </TooltipTrigger>
            <TooltipContent side="right">{l} layout</TooltipContent>
          </Tooltip>
        ))}

        {/* Compare mode toggle */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={() => setCompareMode((v) => !v)}
              data-testid="btn-compare"
              className={`w-9 h-9 flex items-center justify-center rounded transition-colors ${
                compareMode ? "bg-purple-500/20 text-purple-400" : "text-muted-foreground hover:text-foreground hover:bg-accent"
              }`}
            >
              <Columns2 className="w-4 h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Compare mode</TooltipContent>
        </Tooltip>

        <div className="flex-1" />

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={() => setShowUpload((v) => !v)}
              data-testid="btn-upload"
              className="w-9 h-9 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent"
            >
              <Upload className="w-4 h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Load DICOM</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={() => setShowFilmstrip((v) => !v)}
              data-testid="btn-filmstrip"
              className="w-9 h-9 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent"
            >
              <Grid className="w-4 h-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Toggle filmstrip</TooltipContent>
        </Tooltip>
      </aside>

      {/* ── COMPARE MODE ───────────────────────────────────────────────────── */}
      {compareMode ? (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Compare toolbar */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border bg-card flex-shrink-0 z-10">
            <div className="flex items-center gap-1.5">
              <Columns2 className="w-4 h-4 text-purple-400" />
              <span className="text-sm font-semibold tracking-tight">Compare</span>
              <Badge className="text-[10px] h-4 px-1.5 bg-purple-500/20 text-purple-400 border-purple-500/30 font-mono">
                Side-by-Side
              </Badge>
            </div>

            <div className="w-px h-5 bg-border" />

            {/* Colormap */}
            <div className="flex items-center gap-1">
              {(["grayscale", "hot", "cool", "spectrum"] as Colormap[]).map((cm) => (
                <button
                  key={cm}
                  onClick={() => setColormap(cm)}
                  className={`px-2 py-1 text-xs rounded transition-colors font-mono ${
                    colormap === cm ? "bg-primary/20 text-primary" : "bg-secondary text-secondary-foreground hover:bg-accent"
                  }`}
                >
                  {cm === "grayscale" ? "Gray" : cm[0].toUpperCase() + cm.slice(1)}
                </button>
              ))}
            </div>

            <div className="flex-1" />

            {/* Sync scroll toggle */}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => setSyncScroll((v) => !v)}
                  data-testid="btn-sync-scroll"
                  className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs font-mono transition-colors ${
                    syncScroll ? "bg-primary/20 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground hover:bg-accent border border-border"
                  }`}
                >
                  {syncScroll ? <Link className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
                  {syncScroll ? "Scroll locked" : "Scroll free"}
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {syncScroll ? "Panels scroll together — click to unlock" : "Panels scroll independently — click to lock"}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="sm" variant="ghost" onClick={() => setShowOverlay((v) => !v)} className="h-7 w-7 p-0">
                  {showOverlay ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>Toggle overlay</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => setCompareMode(false)}
                  className="w-7 h-7 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                  title="Exit compare mode"
                >
                  <X className="w-4 h-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Exit compare</TooltipContent>
            </Tooltip>
          </div>

          {/* Two panels side by side */}
          <div className="flex flex-1 overflow-hidden">
            {/* Panel A */}
            <ComparePanel
              panelKey="A"
              label="Series A"
              state={panelA}
              onChange={updatePanelA}
              syncSlice={syncScroll && !panelA.showUpload && !panelB.showUpload ? syncSliceIndex : null}
              onSyncSlice={handleSyncA}
              colormap={colormap}
              showOverlay={showOverlay}
              activeTool={activeTool}
            />

            {/* Central divider with sync indicator */}
            <div className="flex flex-col items-center w-px bg-border relative flex-shrink-0">
              {syncScroll && !panelA.showUpload && !panelB.showUpload && (
                <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-10">
                  <div className="bg-card border border-primary/40 rounded-full px-2 py-1 flex items-center gap-1 shadow-lg">
                    <Link className="w-3 h-3 text-primary" />
                    <span className="text-[10px] font-mono text-primary whitespace-nowrap">
                      {syncSliceIndex + 1}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Panel B */}
            <ComparePanel
              panelKey="B"
              label="Series B"
              state={panelB}
              onChange={updatePanelB}
              syncSlice={syncScroll && !panelA.showUpload && !panelB.showUpload ? syncSliceIndex : null}
              onSyncSlice={handleSyncB}
              colormap={colormap}
              showOverlay={showOverlay}
              activeTool={activeTool}
            />
          </div>
        </div>
      ) : (
        /* ── NORMAL MODE ───────────────────────────────────────────────────── */
        <>
          {/* FILMSTRIP */}
          {showFilmstrip && !showUpload && (
            <div className="w-[72px] bg-card border-r border-border flex-shrink-0 p-1 overflow-hidden z-10">
              <FilmStrip
                sliceIndex={activeVP.sliceIndex}
                plane={activeVP.plane}
                onSelect={(i) => updateActive({ sliceIndex: i })}
                dicomSlices={isDicom ? dicomSeries.slices : null}
                windowCenter={activeVP.windowCenter}
                windowWidth={activeVP.windowWidth}
                colormap={colormap}
              />
            </div>
          )}

          {/* MAIN CONTENT */}
          <div className="flex-1 flex flex-col overflow-hidden relative">

            {showUpload && (
              <DicomDropZone onLoad={handleDicomLoad} />
            )}

            {/* TOP TOOLBAR */}
            <div className="flex items-center gap-2 px-3 py-2 border-b border-border bg-card flex-shrink-0 z-10">
              <div className="flex items-center gap-1.5 mr-2">
                <Brain className="w-4 h-4 text-primary" />
                <span className="text-sm font-semibold tracking-tight">NeuroView</span>
                {isDicom ? (
                  <Badge className="text-[10px] h-4 px-1.5 bg-primary/20 text-primary border-primary/30 font-mono">
                    DICOM · {totalSlices} slices
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px] h-4 px-1.5 font-mono text-muted-foreground">
                    Demo
                  </Badge>
                )}
              </div>

              <div className="w-px h-5 bg-border" />

              {(() => {
                const presets = isDicom
                  ? [
                      { label: "Auto", c: (pixelMin + pixelMax) / 2, w: pixelMax - pixelMin },
                      { label: "Brain", c: 40, w: 80 },
                      { label: "Soft", c: 50, w: 350 },
                      { label: "Bone", c: 400, w: 1800 },
                    ]
                  : [
                      { label: "Brain", c: 40, w: 80 },
                      { label: "Bone", c: 400, w: 1800 },
                      { label: "Soft", c: 50, w: 350 },
                      { label: "Blood", c: 60, w: 100 },
                    ];
                return (
                  <div className="flex items-center gap-1">
                    {presets.map(({ label, c, w }) => (
                      <button
                        key={label}
                        onClick={() => syncWindowAll(c, w)}
                        data-testid={`preset-${label.toLowerCase()}`}
                        className="px-2 py-1 text-xs rounded bg-secondary text-secondary-foreground hover:bg-accent transition-colors font-mono"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                );
              })()}

              <div className="w-px h-5 bg-border" />

              <div className="flex items-center gap-1">
                {(["grayscale", "hot", "cool", "spectrum"] as Colormap[]).map((cm) => (
                  <button
                    key={cm}
                    onClick={() => setColormap(cm)}
                    data-testid={`colormap-${cm}`}
                    className={`px-2 py-1 text-xs rounded transition-colors font-mono ${
                      colormap === cm ? "bg-primary/20 text-primary" : "bg-secondary text-secondary-foreground hover:bg-accent"
                    }`}
                  >
                    {cm === "grayscale" ? "Gray" : cm[0].toUpperCase() + cm.slice(1)}
                  </button>
                ))}
              </div>

              <div className="flex-1" />

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => updateActive({ flipH: !activeVP.flipH })} data-testid="btn-flip-h">
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Flip horizontal</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => updateActive({ flipV: !activeVP.flipV })} data-testid="btn-flip-v">
                    <FlipVertical2 className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Flip vertical</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => updateActive({ rotate: (activeVP.rotate + 90) % 360 })} data-testid="btn-rotate">
                    <RotateCcw className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Rotate 90°</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="ghost" onClick={() => setIsPlaying((v) => !v)} data-testid="btn-play-pause" className="h-7 w-7 p-0">
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{isPlaying ? "Pause" : "Play"} cine</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="ghost" onClick={() => setShowOverlay((v) => !v)} data-testid="btn-overlay" className="h-7 w-7 p-0">
                    {showOverlay ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Toggle overlay</TooltipContent>
              </Tooltip>

              {!isDicom && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant={showAnomalies ? "default" : "ghost"}
                      onClick={() => setShowAnomalies((v) => !v)}
                      data-testid="btn-anomalies"
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      AI Findings
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Toggle AI anomaly detection</TooltipContent>
                </Tooltip>
              )}
            </div>

            {/* VIEWPORT AREA */}
            <div className="flex flex-1 overflow-hidden">
              <div className={`flex-1 grid gap-0.5 p-1 bg-[#080b0f] ${gridClass}`}>
                {viewports.slice(0, visibleViewports).map((vp, i) => (
                  <ScanViewport
                    key={i}
                    plane={vp.plane}
                    sliceIndex={vp.sliceIndex}
                    windowCenter={vp.windowCenter}
                    windowWidth={vp.windowWidth}
                    zoom={vp.zoom}
                    colormap={colormap}
                    showOverlay={showOverlay}
                    showAnomalies={showAnomalies && !isDicom}
                    anomalies={showAnomalies && !isDicom ? allAnomalies[i] : []}
                    isActive={activeViewport === i}
                    onActivate={() => setActiveViewport(i)}
                    onSliceChange={(idx) => updateViewport(i, { sliceIndex: idx })}
                    onWindowChange={(center, width) => updateViewport(i, { windowCenter: center, windowWidth: width })}
                    activeTool={activeTool}
                    totalSlices={totalSlices}
                    dicomSlice={isDicom ? (dicomSeries.slices[vp.sliceIndex] ?? null) : null}
                    seriesInfo={seriesInfo}
                    flipH={vp.flipH}
                    flipV={vp.flipV}
                    rotate={vp.rotate}
                  />
                ))}
              </div>

              {/* RIGHT PANEL */}
              <aside className="w-64 flex flex-col border-l border-border bg-card overflow-y-auto flex-shrink-0">

                <div className="p-3 border-b border-border">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Info className="w-3.5 h-3.5 text-muted-foreground" />
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Series Info</span>
                    {isDicom && (
                      <button
                        onClick={() => setShowUpload(true)}
                        className="ml-auto text-muted-foreground hover:text-foreground transition-colors"
                        title="Load new DICOM"
                        data-testid="btn-reload-dicom"
                      >
                        <Upload className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {(isDicom ? [
                      ["Patient", dicomSeries.tags.patientName || "Anonymous"],
                      ["ID", dicomSeries.tags.patientId || "—"],
                      ["Study", formatDicomDate(dicomSeries.tags.studyDate)],
                      ["Modality", dicomSeries.tags.modality],
                      ["Series", dicomSeries.tags.seriesDescription || "—"],
                      ["Slices", String(totalSlices)],
                      ["Size", dicomSeries.tags.rows ? `${dicomSeries.tags.cols}\u00d7${dicomSeries.tags.rows}` : "—"],
                      ["Bits", dicomSeries.tags.bitsAllocated ? `${dicomSeries.tags.bitsAllocated}b stored` : "—"],
                      ["Spacing", dicomSeries.tags.pixelSpacing || "—"],
                      ["Field", dicomSeries.tags.magneticFieldStrength ? `${dicomSeries.tags.magneticFieldStrength}T` : "—"],
                      ["Institution", dicomSeries.tags.institutionName || "—"],
                    ] : [
                      ["Patient", "Anonymous"],
                      ["Modality", "MRI T1 MPRAGE"],
                      ["Date", "Demo scan"],
                      ["Field", "3.0T"],
                      ["Slice \u0394", "1.0mm"],
                      ["FOV", "240mm"],
                    ]).map(([k, v]) => (
                      <div key={k} className="flex justify-between text-xs gap-2">
                        <span className="text-muted-foreground font-mono flex-shrink-0">{k}</span>
                        <span className="text-foreground font-medium text-right truncate">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-3 border-b border-border">
                  <div className="flex items-center gap-1.5 mb-3">
                    <Contrast className="w-3.5 h-3.5 text-muted-foreground" />
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Window / Level</span>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-muted-foreground">Center</span>
                        <span className="font-mono text-primary">{Math.round(activeVP.windowCenter)}</span>
                      </div>
                      <Slider
                        min={wcMin} max={wcMax}
                        step={isDicom ? Math.max(1, Math.round((wcMax - wcMin) / 500)) : 1}
                        value={[activeVP.windowCenter]}
                        onValueChange={([v]) => updateActive({ windowCenter: v })}
                        data-testid="slider-window-center"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-muted-foreground">Width</span>
                        <span className="font-mono text-primary">{Math.round(activeVP.windowWidth)}</span>
                      </div>
                      <Slider
                        min={1} max={wwMax}
                        step={isDicom ? Math.max(1, Math.round(wwMax / 500)) : 1}
                        value={[activeVP.windowWidth]}
                        onValueChange={([v]) => updateActive({ windowWidth: v })}
                        data-testid="slider-window-width"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-muted-foreground">Zoom</span>
                        <span className="font-mono text-primary">{activeVP.zoom.toFixed(1)}×</span>
                      </div>
                      <Slider
                        min={0.5} max={4} step={0.1}
                        value={[activeVP.zoom]}
                        onValueChange={([v]) => updateActive({ zoom: v })}
                        data-testid="slider-zoom"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-3 border-b border-border">
                  <div className="flex items-center gap-1.5 mb-3">
                    <Activity className="w-3.5 h-3.5 text-muted-foreground" />
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Navigation</span>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-muted-foreground">Slice</span>
                      <span className="font-mono text-primary">{activeVP.sliceIndex + 1} / {totalSlices}</span>
                    </div>
                    <Slider
                      min={0} max={totalSlices - 1} step={1}
                      value={[activeVP.sliceIndex]}
                      onValueChange={([v]) => updateActive({ sliceIndex: v })}
                      data-testid="slider-slice"
                    />
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" className="flex-1 h-7 text-xs"
                        onClick={() => updateActive({ sliceIndex: Math.max(0, activeVP.sliceIndex - 1) })}
                        data-testid="btn-prev"
                      >
                        <ChevronLeft className="w-3 h-3 mr-0.5" />Prev
                      </Button>
                      <Button size="sm" variant="outline" className="flex-1 h-7 text-xs"
                        onClick={() => updateActive({ sliceIndex: Math.min(totalSlices - 1, activeVP.sliceIndex + 1) })}
                        data-testid="btn-next"
                      >
                        Next<ChevronRight className="w-3 h-3 ml-0.5" />
                      </Button>
                    </div>
                    <Button size="sm" variant={isPlaying ? "default" : "outline"} className="w-full h-7 text-xs gap-1.5"
                      onClick={() => setIsPlaying((v) => !v)} data-testid="btn-cine"
                    >
                      {isPlaying ? <><Pause className="w-3 h-3" />Stop Cine</> : <><Play className="w-3 h-3" />Play Cine</>}
                    </Button>
                  </div>
                </div>

                <div className="p-3 flex-1">
                  {isDicom ? (
                    <>
                      <div className="flex items-center gap-1.5 mb-2">
                        <FileImage className="w-3.5 h-3.5 text-muted-foreground" />
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Pixel Data</span>
                      </div>
                      {(() => {
                        const slice = dicomSeries.slices[activeVP.sliceIndex];
                        if (!slice) return null;
                        return (
                          <div className="space-y-1">
                            {[
                              ["Min px", String(Math.round(slice.pixelMin))],
                              ["Max px", String(Math.round(slice.pixelMax))],
                              ["Range", String(Math.round(slice.pixelMax - slice.pixelMin))],
                              ["Instance", String(slice.instanceNumber)],
                              ["Size", `${slice.cols}×${slice.rows}`],
                              ["Bits", `${dicomSeries.tags.bitsAllocated}b`],
                              ["Repr", dicomSeries.tags.pixelRepresentation === 1 ? "Signed" : "Unsigned"],
                              ["Intercept", String(dicomSeries.tags.rescaleIntercept)],
                              ["Slope", String(dicomSeries.tags.rescaleSlope)],
                            ].map(([k, v]) => (
                              <div key={k} className="flex justify-between text-xs">
                                <span className="text-muted-foreground font-mono">{k}</span>
                                <span className="text-foreground font-medium">{v}</span>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                      <div className="mt-4 p-2 rounded bg-muted/50 border border-border">
                        <p className="text-[10px] text-muted-foreground leading-snug">
                          Patient data is processed locally. Nothing is sent to any server.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 mb-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-muted-foreground" />
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">AI Findings</span>
                        {Object.values(severityCounts).some(Boolean) && (
                          <div className="ml-auto flex gap-1">
                            {severityCounts.high > 0 && <Badge className="text-[9px] px-1 py-0 bg-red-500/20 text-red-400 border-red-500/30 h-4">{severityCounts.high}H</Badge>}
                            {severityCounts.moderate > 0 && <Badge className="text-[9px] px-1 py-0 bg-orange-500/20 text-orange-400 border-orange-500/30 h-4">{severityCounts.moderate}M</Badge>}
                          </div>
                        )}
                      </div>
                      {showAnomalies && anomalies.length > 0 ? (
                        <div className="space-y-2">
                          {anomalies.map((a, i) => (
                            <div key={i} className={`rounded border p-2 text-xs ${severityColor[a.severity]}`} data-testid={`finding-${i}`}>
                              <div className="flex justify-between items-start mb-1">
                                <span className="font-semibold text-[11px]">{a.region}</span>
                                <Badge className={`text-[9px] px-1 py-0 h-4 border ${severityColor[a.severity]}`}>{a.severity}</Badge>
                              </div>
                              <p className="text-[11px] opacity-80 leading-snug">{a.description}</p>
                              <div className="mt-1 font-mono text-[10px] opacity-60">conf: {Math.round(a.confidence * 100)}%</div>
                            </div>
                          ))}
                        </div>
                      ) : showAnomalies ? (
                        <div className="text-xs text-muted-foreground text-center py-4 opacity-60">No findings on this slice</div>
                      ) : (
                        <div className="text-xs text-muted-foreground text-center py-4 opacity-60">AI detection disabled</div>
                      )}
                      <div className="mt-4 p-2 rounded bg-muted/50 border border-border">
                        <p className="text-[10px] text-muted-foreground leading-snug">
                          AI findings are for demo purposes only. Not intended for clinical use.
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </aside>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
