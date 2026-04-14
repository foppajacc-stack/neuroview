// MRI/DICOM utility functions

export interface MRISlice {
  index: number;
  imageData: ImageData;
  canvas: HTMLCanvasElement;
}

export interface WindowLevel {
  center: number;
  width: number;
}

export interface Annotation {
  id: string;
  x: number; // 0-1 relative
  y: number; // 0-1 relative
  label: string;
  type: "finding" | "measurement" | "roi";
  color: string;
}

export interface AnomalyResult {
  region: string;
  confidence: number;
  severity: "low" | "moderate" | "high";
  description: string;
  bbox?: { x: number; y: number; w: number; h: number };
}

// Apply windowing (window center / width) to grayscale pixel data
export function applyWindowing(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  windowCenter: number,
  windowWidth: number
) {
  const lower = windowCenter - windowWidth / 2;
  const upper = windowCenter + windowWidth / 2;
  for (let i = 0; i < src.length; i += 4) {
    const raw = src[i]; // grayscale from R channel
    let mapped: number;
    if (raw <= lower) mapped = 0;
    else if (raw >= upper) mapped = 255;
    else mapped = Math.round(((raw - lower) / windowWidth) * 255);
    dst[i] = mapped;
    dst[i + 1] = mapped;
    dst[i + 2] = mapped;
    dst[i + 3] = 255;
  }
}

// Apply false-color LUT (hot/cold/spectrum)
export function applyColormap(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  colormap: "grayscale" | "hot" | "cool" | "spectrum"
) {
  for (let i = 0; i < src.length; i += 4) {
    const v = src[i] / 255;
    let r = 0, g = 0, b = 0;
    if (colormap === "grayscale") {
      r = g = b = src[i];
    } else if (colormap === "hot") {
      r = Math.min(255, Math.round(v * 3 * 255));
      g = Math.min(255, Math.max(0, Math.round((v * 3 - 1) * 255)));
      b = Math.min(255, Math.max(0, Math.round((v * 3 - 2) * 255)));
    } else if (colormap === "cool") {
      r = Math.round(v * 255);
      g = Math.round((1 - v) * 255);
      b = 255;
    } else if (colormap === "spectrum") {
      if (v < 0.25) { r = 0; g = Math.round(v * 4 * 255); b = 255; }
      else if (v < 0.5) { r = 0; g = 255; b = Math.round((0.5 - v) * 4 * 255); }
      else if (v < 0.75) { r = Math.round((v - 0.5) * 4 * 255); g = 255; b = 0; }
      else { r = 255; g = Math.round((1 - v) * 4 * 255); b = 0; }
    }
    dst[i] = r; dst[i + 1] = g; dst[i + 2] = b; dst[i + 3] = 255;
  }
}

// Generate a synthetic brain MRI slice using canvas
export function generateBrainSlice(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sliceIndex: number,
  totalSlices: number,
  plane: "axial" | "coronal" | "sagittal"
) {
  const cx = width / 2;
  const cy = height / 2;
  const t = sliceIndex / totalSlices; // 0..1 position through brain

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);

  // Skull outline
  const skullRx = plane === "sagittal" ? width * 0.38 : width * 0.36;
  const skullRy = plane === "sagittal" ? height * 0.42 : height * 0.38;
  const skullOpacity = 1 - Math.abs(t - 0.5) * 1.2;
  if (skullOpacity > 0) {
    const skullGrad = ctx.createRadialGradient(cx, cy, skullRx * 0.85, cx, cy, Math.max(skullRx, skullRy));
    skullGrad.addColorStop(0, `rgba(180,160,140,${skullOpacity * 0.9})`);
    skullGrad.addColorStop(1, `rgba(120,110,90,${skullOpacity * 0.4})`);
    ctx.beginPath();
    ctx.ellipse(cx, cy, skullRx, skullRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = skullGrad;
    ctx.fill();
  }

  // Brain tissue
  const brainRx = skullRx * 0.85;
  const brainRy = skullRy * 0.85;
  const brainGrad = ctx.createRadialGradient(cx - brainRx * 0.1, cy - brainRy * 0.1, 0, cx, cy, Math.max(brainRx, brainRy));
  brainGrad.addColorStop(0, `rgba(200,180,160,${skullOpacity})`);
  brainGrad.addColorStop(0.6, `rgba(160,140,120,${skullOpacity * 0.9})`);
  brainGrad.addColorStop(1, `rgba(80,70,60,${skullOpacity * 0.5})`);
  ctx.beginPath();
  ctx.ellipse(cx, cy, brainRx, brainRy, 0, 0, Math.PI * 2);
  ctx.fillStyle = brainGrad;
  ctx.fill();

  // Cortical sulci (folds)
  ctx.strokeStyle = `rgba(60,50,40,${skullOpacity * 0.7})`;
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + sliceIndex * 0.1;
    const r1 = brainRx * 0.55;
    const r2 = brainRx * 0.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * (r1 * brainRy / brainRx));
    ctx.bezierCurveTo(
      cx + Math.cos(angle + 0.3) * r2,
      cy + Math.sin(angle + 0.3) * (r2 * brainRy / brainRx),
      cx + Math.cos(angle - 0.3) * r2,
      cy + Math.sin(angle - 0.3) * (r2 * brainRy / brainRx),
      cx + Math.cos(angle + 0.6) * r1,
      cy + Math.sin(angle + 0.6) * (r1 * brainRy / brainRx)
    );
    ctx.stroke();
  }

  // Lateral ventricles (central dark areas)
  if (Math.abs(t - 0.45) < 0.25 && plane !== "sagittal") {
    const ventScale = 1 - Math.abs(t - 0.45) * 4;
    ctx.fillStyle = `rgba(15,20,25,${ventScale * 0.9})`;
    // Left ventricle
    ctx.beginPath();
    ctx.ellipse(cx - brainRx * 0.18, cy - brainRy * 0.05, brainRx * 0.12 * ventScale, brainRy * 0.08 * ventScale, -0.3, 0, Math.PI * 2);
    ctx.fill();
    // Right ventricle
    ctx.beginPath();
    ctx.ellipse(cx + brainRx * 0.18, cy - brainRy * 0.05, brainRx * 0.12 * ventScale, brainRy * 0.08 * ventScale, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // White matter (brighter central region)
  const wmGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, brainRx * 0.4);
  wmGrad.addColorStop(0, `rgba(220,210,195,${skullOpacity * 0.6})`);
  wmGrad.addColorStop(1, `rgba(0,0,0,0)`);
  ctx.beginPath();
  ctx.ellipse(cx, cy, brainRx * 0.4, brainRy * 0.4, 0, 0, Math.PI * 2);
  ctx.fillStyle = wmGrad;
  ctx.fill();

  // Corpus callosum (axial mid slices)
  if (plane === "axial" && Math.abs(t - 0.5) < 0.1) {
    ctx.fillStyle = `rgba(200,185,165,${skullOpacity * 0.8})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, brainRx * 0.25, brainRy * 0.06, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Add subtle noise for realism
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 0) {
      const noise = (Math.random() - 0.5) * 10;
      data[i] = Math.max(0, Math.min(255, data[i] + noise));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + noise));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + noise));
    }
  }
  ctx.putImageData(imageData, 0, 0);
}

// Simulate AI anomaly detection
export function detectAnomalies(sliceIndex: number, totalSlices: number): AnomalyResult[] {
  // Deterministic pseudo-anomalies based on slice position
  const results: AnomalyResult[] = [];
  const t = sliceIndex / totalSlices;
  
  if (t > 0.3 && t < 0.5 && sliceIndex % 7 === 2) {
    results.push({
      region: "Left Frontal Lobe",
      confidence: 0.82,
      severity: "moderate",
      description: "Hypointense region, possible white matter lesion",
      bbox: { x: 0.25, y: 0.28, w: 0.12, h: 0.10 },
    });
  }
  if (t > 0.4 && t < 0.6 && sliceIndex % 11 === 4) {
    results.push({
      region: "Right Parietal Cortex",
      confidence: 0.67,
      severity: "low",
      description: "Minor asymmetry detected",
      bbox: { x: 0.58, y: 0.35, w: 0.10, h: 0.09 },
    });
  }
  if (t > 0.55 && t < 0.7 && sliceIndex % 13 === 6) {
    results.push({
      region: "Posterior Fossa",
      confidence: 0.91,
      severity: "high",
      description: "Hyperintense focus, follow-up recommended",
      bbox: { x: 0.42, y: 0.62, w: 0.14, h: 0.12 },
    });
  }
  return results;
}
