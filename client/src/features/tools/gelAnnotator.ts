import { fromArrayBuffer as fromGeoTiffArrayBuffer } from "geotiff";
import * as UTIF from "utif";

export type GelSignalMode = "dark-bands" | "light-bands";
export type GelExportVariant = "raw" | "adjusted" | "annotated";
export type GelExportFormat = "png" | "jpeg" | "svg" | "pdf";
export type GelLadderPresetId = "precision-plus" | "page-ruler";

export type GelDisplaySettings = {
  brightness: number;
  contrast: number;
  invert: boolean;
};

export type GelDisplayRange = {
  low: number;
  high: number;
};

export type GelIntensityHistogram = {
  bins: Uint32Array;
  maxCount: number;
  min: number;
  max: number;
};

export type GelSourceIntensityRange = {
  min: number;
  max: number;
};

export type GelLoadedImage = {
  fileName: string;
  mimeType: string;
  sourceExtension: string;
  width: number;
  height: number;
  imageData: ImageData;
  sourceIntensityData?: Float32Array | null;
  sourceIntensityRange?: GelSourceIntensityRange | null;
  sourcePhotometric?: number | null;
};

export type GelTextAnnotation = {
  id: string;
  kind: "text";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  text: string;
  color: string;
  background: string;
  fontSize: number;
};

export type GelBoxAnnotation = {
  id: string;
  kind: "box";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  label: string;
  color: string;
  strokeWidth: number;
};

export type GelLineAnnotation = {
  id: string;
  kind: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  color: string;
  strokeWidth: number;
};

export type GelAnnotation =
  | GelTextAnnotation
  | GelBoxAnnotation
  | GelLineAnnotation;

export type GelQuantBoxResult = {
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  areaPixels: number;
  meanIntensity: number;
  meanSignal: number;
  integratedSignal: number;
  minIntensity: number;
  maxIntensity: number;
};

export type GelLineProfileResult = {
  values: number[];
  lengthPixels: number;
  meanSignal: number;
  peakSignal: number;
  troughSignal: number;
};

export type GelBoxIntensityMetrics = {
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  areaPixels: number;
  minIntensity: number;
  maxIntensity: number;
  averageIntensity: number;
  values: number[];
};

export type GelLineIntensityProfileResult = {
  values: number[];
  lengthPixels: number;
  minIntensity: number;
  maxIntensity: number;
  averageIntensity: number;
};

type PdfBinaryChunk = Uint8Array | string;

export const GEL_FILE_ACCEPT =
  ".png,.jpg,.jpeg,.gif,.bmp,.webp,.tif,.tiff,.gel,image/*";

export const GEL_LADDER_PRESETS: Array<{
  id: GelLadderPresetId;
  label: string;
  values: string[];
}> = [
  {
    id: "precision-plus",
    label: "Protein ladder",
    values: ["250", "150", "100", "75", "50", "37", "25", "20", "15", "10"],
  },
  {
    id: "page-ruler",
    label: "Base-pair ruler",
    values: ["10 kb", "8 kb", "6 kb", "5 kb", "4 kb", "3 kb", "2 kb", "1 kb", "500 bp"],
  },
];

export function clamp(value: number, min = 0, max = 1) {
  if (Number.isNaN(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function sanitizeGelBaseName(fileName: string) {
  const withoutExtension = fileName.replace(/\.[^.]+$/, "").trim();
  const sanitized = withoutExtension.replace(/[^a-z0-9._-]+/gi, "-").replace(/-+/g, "-");
  return sanitized.replace(/^-|-$/g, "") || "gel-annotator";
}

export function createEmptyDisplaySettings(): GelDisplaySettings {
  return {
    brightness: 0,
    contrast: 0,
    invert: false,
  };
}

export function computeAutoDisplayRange(
  imageData: ImageData,
  lowPercentile = 0.01,
  highPercentile = 0.995,
): GelDisplayRange {
  const histogram = new Uint32Array(256);
  const { data } = imageData;
  const pixelCount = Math.max(1, imageData.width * imageData.height);
  for (let index = 0; index < data.length; index += 4) {
    const luminance = Math.round(
      data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114,
    );
    histogram[Math.max(0, Math.min(255, luminance))] += 1;
  }
  const lowTarget = pixelCount * clamp(lowPercentile, 0, 1);
  const highTarget = pixelCount * clamp(highPercentile, 0, 1);
  let cumulative = 0;
  let low = 0;
  let high = 255;
  for (let value = 0; value < histogram.length; value += 1) {
    cumulative += histogram[value] ?? 0;
    if (cumulative >= lowTarget) {
      low = value;
      break;
    }
  }
  cumulative = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    cumulative += histogram[value] ?? 0;
    if (cumulative >= highTarget) {
      high = value;
      break;
    }
  }
  if (high <= low) {
    return { low: 0, high: 255 };
  }
  return { low, high };
}

export function computeSourceAutoDisplayRange(
  sourceIntensityData: ArrayLike<number>,
  lowPercentile = 0.01,
  highPercentile = 0.995,
): GelDisplayRange {
  const values: number[] = [];
  const stride = Math.max(1, Math.floor(sourceIntensityData.length / 65536));
  for (let index = 0; index < sourceIntensityData.length; index += stride) {
    const value = Number(sourceIntensityData[index]);
    if (Number.isFinite(value)) values.push(value);
  }
  if (!values.length) {
    return { low: 0, high: 1 };
  }
  values.sort((left, right) => left - right);
  const lowIndex = Math.min(
    values.length - 1,
    Math.max(0, Math.floor((values.length - 1) * clamp(lowPercentile, 0, 1))),
  );
  const highIndex = Math.min(
    values.length - 1,
    Math.max(lowIndex + 1, Math.floor((values.length - 1) * clamp(highPercentile, 0, 1))),
  );
  const low = values[lowIndex] ?? values[0] ?? 0;
  const high = values[highIndex] ?? values[values.length - 1] ?? low + 1;
  return high > low ? { low, high } : { low, high: low + 1 };
}

function computeSourceIntensityRange(sourceIntensityData: ArrayLike<number>): GelSourceIntensityRange | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < sourceIntensityData.length; index += 1) {
    const value = Number(sourceIntensityData[index]);
    if (!Number.isFinite(value)) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min, max: max > min ? max : min + 1 };
}

export function cropLoadedGelImage(
  image: GelLoadedImage,
  rect: Pick<GelBoxAnnotation, "x" | "y" | "width" | "height">,
): GelLoadedImage {
  const left = Math.max(0, Math.min(image.width - 1, Math.round(rect.x * image.width)));
  const top = Math.max(0, Math.min(image.height - 1, Math.round(rect.y * image.height)));
  const right = Math.max(left + 1, Math.min(image.width, Math.round((rect.x + rect.width) * image.width)));
  const bottom = Math.max(top + 1, Math.min(image.height, Math.round((rect.y + rect.height) * image.height)));
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);

  const nextRgba = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const srcStart = ((top + row) * image.width + left) * 4;
    const srcEnd = srcStart + width * 4;
    nextRgba.set(image.imageData.data.slice(srcStart, srcEnd), row * width * 4);
  }

  let nextSourceIntensityData: Float32Array | null = null;
  let nextSourceIntensityRange: GelSourceIntensityRange | null = null;
  if (image.sourceIntensityData) {
    nextSourceIntensityData = new Float32Array(width * height);
    for (let row = 0; row < height; row += 1) {
      const srcStart = (top + row) * image.width + left;
      const srcEnd = srcStart + width;
      nextSourceIntensityData.set(image.sourceIntensityData.slice(srcStart, srcEnd), row * width);
    }
    nextSourceIntensityRange = computeSourceIntensityRange(nextSourceIntensityData);
  }

  return {
    ...image,
    width,
    height,
    imageData: new ImageData(nextRgba, width, height),
    sourceIntensityData: nextSourceIntensityData,
    sourceIntensityRange: nextSourceIntensityRange,
  };
}

export function computeLuminanceBuffer(imageData: ImageData) {
  const values = new Float32Array(imageData.width * imageData.height);
  const { data } = imageData;
  for (let srcIndex = 0, destIndex = 0; srcIndex < data.length; srcIndex += 4, destIndex += 1) {
    values[destIndex] =
      data[srcIndex] * 0.299 + data[srcIndex + 1] * 0.587 + data[srcIndex + 2] * 0.114;
  }
  return values;
}

export function computeIntensityHistogram(
  imageDataOrSource: ImageData | ArrayLike<number>,
  binCount = 128,
  sourceRange?: GelSourceIntensityRange | null,
  clipToRange = false,
): GelIntensityHistogram {
  const safeBinCount = Math.max(16, Math.min(256, Math.floor(binCount)));
  const bins = new Uint32Array(safeBinCount);
  let maxCount = 0;
  let min = sourceRange?.min ?? Number.POSITIVE_INFINITY;
  let max = sourceRange?.max ?? Number.NEGATIVE_INFINITY;
  const hasFixedRange = sourceRange != null;

  const pushValue = (rawValue: number) => {
    if (!Number.isFinite(rawValue)) return;
    min = Math.min(min, rawValue);
    max = Math.max(max, rawValue);
  };

  if (!hasFixedRange) {
    if ("data" in imageDataOrSource) {
      const { data } = imageDataOrSource;
      for (let index = 0; index < data.length; index += 4) {
        const luminance =
          data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
        pushValue(luminance);
      }
    } else {
      for (let index = 0; index < imageDataOrSource.length; index += 1) {
        pushValue(Number(imageDataOrSource[index]));
      }
    }
  }

  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    min = 0;
    max = 255;
  }

  const valueRange = max - min || 1;
  if ("data" in imageDataOrSource) {
    const { data } = imageDataOrSource;
    for (let index = 0; index < data.length; index += 4) {
      const luminance =
        data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
      if (clipToRange && (luminance < min || luminance > max)) continue;
      const normalized = clamp((luminance - min) / valueRange, 0, 1);
      const binIndex = Math.min(safeBinCount - 1, Math.floor(normalized * safeBinCount));
      bins[binIndex] += 1;
      maxCount = Math.max(maxCount, bins[binIndex] ?? 0);
    }
  } else {
    for (let index = 0; index < imageDataOrSource.length; index += 1) {
      const value = Number(imageDataOrSource[index]);
      if (!Number.isFinite(value)) continue;
      if (clipToRange && (value < min || value > max)) continue;
      const normalized = clamp((value - min) / valueRange, 0, 1);
      const binIndex = Math.min(safeBinCount - 1, Math.floor(normalized * safeBinCount));
      bins[binIndex] += 1;
      maxCount = Math.max(maxCount, bins[binIndex] ?? 0);
    }
  }

  return { bins, maxCount, min, max };
}

export function renderSourceIntensityImageData(params: {
  sourceIntensityData: ArrayLike<number>;
  width: number;
  height: number;
  displayRange: GelDisplayRange;
  sourcePhotometric?: number | null;
}) {
  const { sourceIntensityData, width, height, displayRange, sourcePhotometric } = params;
  const area = width * height;
  const rgba = new Uint8ClampedArray(area * 4);
  const low = displayRange.low;
  const high = displayRange.high > low ? displayRange.high : low + 1;
  const scale = 255 / (high - low);
  for (let index = 0; index < area; index += 1) {
    const sample = Number(sourceIntensityData[index] ?? low);
    let value = Math.round((sample - low) * scale);
    value = Math.round(clamp(value, 0, 255));
    if (sourcePhotometric === 0) value = 255 - value;
    const rgbaIndex = index * 4;
    rgba[rgbaIndex] = value;
    rgba[rgbaIndex + 1] = value;
    rgba[rgbaIndex + 2] = value;
    rgba[rgbaIndex + 3] = 255;
  }
  return new ImageData(rgba, width, height);
}

export function applyDisplaySettingsToImageData(
  source: ImageData,
  settings: GelDisplaySettings,
  displayRange?: GelDisplayRange | null,
) {
  const contrastScale = (100 + settings.contrast) / 100;
  const brightnessShift = settings.brightness * 2.55;
  const low = displayRange?.low ?? 0;
  const high = displayRange?.high ?? 255;
  const rangeScale = high > low ? 255 / (high - low) : 1;
  const next = new Uint8ClampedArray(source.data.length);
  const { data } = source;
  for (let index = 0; index < data.length; index += 4) {
    for (let offset = 0; offset < 3; offset += 1) {
      let value = data[index + offset];
      value = (value - low) * rangeScale;
      value = (value - 128) * contrastScale + 128 + brightnessShift;
      if (settings.invert) value = 255 - value;
      next[index + offset] = Math.round(clamp(value, 0, 255));
    }
    next[index + 3] = data[index + 3];
  }
  return new ImageData(next, source.width, source.height);
}

function normalizedToPixelRect(
  rect: Pick<GelBoxAnnotation, "x" | "y" | "width" | "height">,
  width: number,
  height: number,
) {
  const x = clamp(rect.x) * width;
  const y = clamp(rect.y) * height;
  const right = clamp(rect.x + rect.width) * width;
  const bottom = clamp(rect.y + rect.height) * height;
  const leftPx = Math.max(0, Math.floor(Math.min(x, right)));
  const topPx = Math.max(0, Math.floor(Math.min(y, bottom)));
  const rightPx = Math.min(width, Math.ceil(Math.max(x, right)));
  const bottomPx = Math.min(height, Math.ceil(Math.max(y, bottom)));
  return {
    x: leftPx,
    y: topPx,
    width: Math.max(1, rightPx - leftPx),
    height: Math.max(1, bottomPx - topPx),
  };
}

function signalFromIntensity(intensity: number, mode: GelSignalMode) {
  return mode === "dark-bands" ? 255 - intensity : intensity;
}

export function quantifyBoxRegion(params: {
  luminance: Float32Array;
  width: number;
  height: number;
  rect: Pick<GelBoxAnnotation, "x" | "y" | "width" | "height">;
  signalMode: GelSignalMode;
}): GelQuantBoxResult {
  const { luminance, width, height, rect, signalMode } = params;
  const bounds = normalizedToPixelRect(rect, width, height);
  let sumIntensity = 0;
  let sumSignal = 0;
  let minIntensity = Number.POSITIVE_INFINITY;
  let maxIntensity = Number.NEGATIVE_INFINITY;
  const yLimit = bounds.y + bounds.height;
  const xLimit = bounds.x + bounds.width;
  for (let y = bounds.y; y < yLimit; y += 1) {
    const rowOffset = y * width;
    for (let x = bounds.x; x < xLimit; x += 1) {
      const intensity = luminance[rowOffset + x] ?? 0;
      sumIntensity += intensity;
      sumSignal += signalFromIntensity(intensity, signalMode);
      minIntensity = Math.min(minIntensity, intensity);
      maxIntensity = Math.max(maxIntensity, intensity);
    }
  }
  const areaPixels = bounds.width * bounds.height;
  return {
    bounds,
    areaPixels,
    meanIntensity: areaPixels > 0 ? sumIntensity / areaPixels : 0,
    meanSignal: areaPixels > 0 ? sumSignal / areaPixels : 0,
    integratedSignal: sumSignal,
    minIntensity: Number.isFinite(minIntensity) ? minIntensity : 0,
    maxIntensity: Number.isFinite(maxIntensity) ? maxIntensity : 0,
  };
}

function sampleLuminanceBilinear(
  luminance: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
) {
  const safeX = clamp(x, 0, width - 1);
  const safeY = clamp(y, 0, height - 1);
  const x0 = Math.floor(safeX);
  const y0 = Math.floor(safeY);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const dx = safeX - x0;
  const dy = safeY - y0;
  const topLeft = luminance[y0 * width + x0] ?? 0;
  const topRight = luminance[y0 * width + x1] ?? topLeft;
  const bottomLeft = luminance[y1 * width + x0] ?? topLeft;
  const bottomRight = luminance[y1 * width + x1] ?? topLeft;
  const top = topLeft * (1 - dx) + topRight * dx;
  const bottom = bottomLeft * (1 - dx) + bottomRight * dx;
  return top * (1 - dy) + bottom * dy;
}

function sampleValuesBilinear(
  values: ArrayLike<number>,
  width: number,
  height: number,
  x: number,
  y: number,
) {
  const safeX = clamp(x, 0, width - 1);
  const safeY = clamp(y, 0, height - 1);
  const x0 = Math.floor(safeX);
  const y0 = Math.floor(safeY);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const dx = safeX - x0;
  const dy = safeY - y0;
  const topLeft = Number(values[y0 * width + x0] ?? 0);
  const topRight = Number(values[y0 * width + x1] ?? topLeft);
  const bottomLeft = Number(values[y1 * width + x0] ?? topLeft);
  const bottomRight = Number(values[y1 * width + x1] ?? topLeft);
  const top = topLeft * (1 - dx) + topRight * dx;
  const bottom = bottomLeft * (1 - dx) + bottomRight * dx;
  return top * (1 - dy) + bottom * dy;
}

export function quantifyBoxIntensityRegion(params: {
  values: ArrayLike<number>;
  width: number;
  height: number;
  rect: Pick<GelBoxAnnotation, "x" | "y" | "width" | "height">;
}): GelBoxIntensityMetrics {
  const { values, width, height, rect } = params;
  const bounds = normalizedToPixelRect(rect, width, height);
  const sampledValues: number[] = [];
  let sumIntensity = 0;
  let minIntensity = Number.POSITIVE_INFINITY;
  let maxIntensity = Number.NEGATIVE_INFINITY;
  const yLimit = bounds.y + bounds.height;
  const xLimit = bounds.x + bounds.width;
  for (let y = bounds.y; y < yLimit; y += 1) {
    const rowOffset = y * width;
    for (let x = bounds.x; x < xLimit; x += 1) {
      const intensity = Number(values[rowOffset + x] ?? 0);
      sampledValues.push(intensity);
      sumIntensity += intensity;
      minIntensity = Math.min(minIntensity, intensity);
      maxIntensity = Math.max(maxIntensity, intensity);
    }
  }
  const areaPixels = bounds.width * bounds.height;
  return {
    bounds,
    areaPixels,
    minIntensity: Number.isFinite(minIntensity) ? minIntensity : 0,
    maxIntensity: Number.isFinite(maxIntensity) ? maxIntensity : 0,
    averageIntensity: areaPixels > 0 ? sumIntensity / areaPixels : 0,
    values: sampledValues,
  };
}

export function sampleLineIntensityProfile(params: {
  values: ArrayLike<number>;
  width: number;
  height: number;
  line: Pick<GelLineAnnotation, "x1" | "y1" | "x2" | "y2">;
}): GelLineIntensityProfileResult {
  const { values, width, height, line } = params;
  const x1 = clamp(line.x1) * (width - 1);
  const y1 = clamp(line.y1) * (height - 1);
  const x2 = clamp(line.x2) * (width - 1);
  const y2 = clamp(line.y2) * (height - 1);
  const lengthPixels = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
  const sampleCount = Math.max(2, Math.ceil(lengthPixels * 1.5));
  const sampledValues: number[] = [];
  let minIntensity = Number.POSITIVE_INFINITY;
  let maxIntensity = Number.NEGATIVE_INFINITY;
  let sumIntensity = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    const t = sampleCount === 1 ? 0 : index / (sampleCount - 1);
    const intensity = sampleValuesBilinear(
      values,
      width,
      height,
      x1 + (x2 - x1) * t,
      y1 + (y2 - y1) * t,
    );
    sampledValues.push(intensity);
    sumIntensity += intensity;
    minIntensity = Math.min(minIntensity, intensity);
    maxIntensity = Math.max(maxIntensity, intensity);
  }
  return {
    values: sampledValues,
    lengthPixels,
    minIntensity: Number.isFinite(minIntensity) ? minIntensity : 0,
    maxIntensity: Number.isFinite(maxIntensity) ? maxIntensity : 0,
    averageIntensity: sampledValues.length ? sumIntensity / sampledValues.length : 0,
  };
}

export function sampleLineProfile(params: {
  luminance: Float32Array;
  width: number;
  height: number;
  line: Pick<GelLineAnnotation, "x1" | "y1" | "x2" | "y2">;
  signalMode: GelSignalMode;
}): GelLineProfileResult {
  const { luminance, width, height, line, signalMode } = params;
  const x1 = clamp(line.x1) * (width - 1);
  const y1 = clamp(line.y1) * (height - 1);
  const x2 = clamp(line.x2) * (width - 1);
  const y2 = clamp(line.y2) * (height - 1);
  const lengthPixels = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
  const sampleCount = Math.max(2, Math.ceil(lengthPixels * 1.5));
  const values: number[] = [];
  let peakSignal = Number.NEGATIVE_INFINITY;
  let troughSignal = Number.POSITIVE_INFINITY;
  let sumSignal = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    const t = sampleCount === 1 ? 0 : index / (sampleCount - 1);
    const intensity = sampleLuminanceBilinear(
      luminance,
      width,
      height,
      x1 + (x2 - x1) * t,
      y1 + (y2 - y1) * t,
    );
    const signal = signalFromIntensity(intensity, signalMode);
    values.push(signal);
    sumSignal += signal;
    peakSignal = Math.max(peakSignal, signal);
    troughSignal = Math.min(troughSignal, signal);
  }
  return {
    values,
    lengthPixels,
    meanSignal: values.length ? sumSignal / values.length : 0,
    peakSignal: Number.isFinite(peakSignal) ? peakSignal : 0,
    troughSignal: Number.isFinite(troughSignal) ? troughSignal : 0,
  };
}

export function buildProfileSvgPath(
  values: number[],
  width = 260,
  height = 120,
  padding = 10,
) {
  if (!values.length) return "";
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const valueRange = Math.max(1, maxValue - minValue);
  return values
    .map((value, index) => {
      const x =
        padding +
        (index / Math.max(1, values.length - 1)) * Math.max(1, width - padding * 2);
      const y =
        height -
        padding -
        ((value - minValue) / valueRange) * Math.max(1, height - padding * 2);
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
}

export function buildLaneLabelAnnotations(
  laneCount: number,
  imageWidth: number,
  imageHeight: number,
) {
  const safeLaneCount = Math.max(1, Math.min(24, Math.floor(laneCount)));
  const annotations: GelTextAnnotation[] = [];
  const laneWidth = 0.82 / safeLaneCount;
  const textHeight = Math.max(0.05, 34 / Math.max(1, imageHeight));
  const fontSize = Math.max(13, Math.round(imageHeight * 0.028));
  for (let index = 0; index < safeLaneCount; index += 1) {
    const centerX = 0.09 + laneWidth * (index + 0.5);
    annotations.push({
      id: `lane-${index + 1}`,
      kind: "text",
      x: clamp(centerX - laneWidth * 0.42),
      y: 0.03,
      width: clamp(laneWidth * 0.84, 0.04, 0.12),
      height: textHeight,
      rotation: 0,
      text: `Lane ${index + 1}`,
      color: "#0f172a",
      background: "rgba(255,255,255,0.78)",
      fontSize,
    });
  }
  return annotations;
}

export function buildLadderAnnotations(params: {
  presetId: GelLadderPresetId;
  side: "left" | "right";
  imageHeight: number;
}) {
  const preset = GEL_LADDER_PRESETS.find((entry) => entry.id === params.presetId) ?? GEL_LADDER_PRESETS[0];
  const fontSize = Math.max(13, Math.round(params.imageHeight * 0.024));
  const step = 0.76 / Math.max(1, preset.values.length - 1);
  const baseX = params.side === "left" ? 0.02 : 0.88;
  const annotations: GelTextAnnotation[] = [];
  preset.values.forEach((value, index) => {
    annotations.push({
      id: `ladder-${preset.id}-${params.side}-${index}`,
      kind: "text",
      x: baseX,
      y: 0.14 + step * index,
      width: 0.1,
      height: Math.max(0.04, 30 / Math.max(1, params.imageHeight)),
      rotation: 0,
      text: value,
      color: "#7c2d12",
      background: "rgba(255,248,235,0.88)",
      fontSize,
    });
  });
  return annotations;
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function scoreGeoTiffImage(image: any) {
  const width = Number(image?.getWidth?.() ?? 0);
  const height = Number(image?.getHeight?.() ?? 0);
  const area = width * height;
  const photometric = Number(image?.fileDirectory?.getValue?.("PhotometricInterpretation") ?? 1);
  const samplesPerPixel = Number(image?.getSamplesPerPixel?.() ?? 1);
  const newSubfileType = Number(image?.fileDirectory?.getValue?.("NewSubfileType") ?? 0);
  const isReducedResolution = (newSubfileType & 1) !== 0;
  const supportedPhotometric =
    photometric === 0 ||
    photometric === 1 ||
    photometric === 2 ||
    photometric === 3 ||
    photometric === 5 ||
    photometric === 6 ||
    photometric === 8;

  return (
    area +
    (supportedPhotometric ? 1_000_000_000_000 : 0) +
    (samplesPerPixel === 1 || photometric === 2 ? 100_000_000_000 : 0) -
    (isReducedResolution ? 10_000_000_000_000 : 0)
  );
}

function packByteInterleavedRasterToRgba(
  raster: ArrayLike<number>,
  width: number,
  height: number,
  channelCount: number,
) {
  const area = width * height;
  const rgba = new Uint8Array(area * 4);
  for (let index = 0; index < area; index += 1) {
    const rasterOffset = index * channelCount;
    const rgbaOffset = index * 4;
    rgba[rgbaOffset] = Math.round(clamp(Number(raster[rasterOffset] ?? 0), 0, 255));
    rgba[rgbaOffset + 1] = Math.round(clamp(Number(raster[rasterOffset + 1] ?? raster[rasterOffset] ?? 0), 0, 255));
    rgba[rgbaOffset + 2] = Math.round(clamp(Number(raster[rasterOffset + 2] ?? raster[rasterOffset] ?? 0), 0, 255));
    rgba[rgbaOffset + 3] =
      channelCount >= 4
        ? Math.round(clamp(Number(raster[rasterOffset + 3] ?? 255), 0, 255))
        : 255;
  }
  return rgba;
}

function sampleRangeForType(bitsPerSample: number, sampleFormat: number) {
  if (!Number.isFinite(bitsPerSample) || bitsPerSample <= 0) {
    return { min: 0, max: 255 };
  }
  if (sampleFormat === 2) {
    const magnitude = Math.pow(2, bitsPerSample - 1);
    return { min: -magnitude, max: magnitude - 1 };
  }
  if (sampleFormat === 3) {
    return null;
  }
  return { min: 0, max: Math.pow(2, bitsPerSample) - 1 };
}

function normalizeSampleToByte(value: number, bitsPerSample: number, sampleFormat: number) {
  if (!Number.isFinite(value)) return 0;
  if (sampleFormat === 3) {
    return Math.round(clamp(value, 0, 1) * 255);
  }
  const range = sampleRangeForType(bitsPerSample, sampleFormat);
  if (!range || range.max <= range.min) {
    return Math.round(clamp(value, 0, 255));
  }
  const normalized = (value - range.min) / (range.max - range.min);
  return Math.round(clamp(normalized, 0, 1) * 255);
}

function packScaledInterleavedRasterToRgba(params: {
  raster: ArrayLike<number>;
  width: number;
  height: number;
  channelCount: number;
  bitsPerSample: number[];
  sampleFormats: number[];
}) {
  const { raster, width, height, channelCount, bitsPerSample, sampleFormats } = params;
  const area = width * height;
  const rgba = new Uint8Array(area * 4);
  for (let index = 0; index < area; index += 1) {
    const rasterOffset = index * channelCount;
    const rgbaOffset = index * 4;
    const redBits = bitsPerSample[0] ?? 8;
    const greenBits = bitsPerSample[1] ?? redBits;
    const blueBits = bitsPerSample[2] ?? redBits;
    const alphaBits = bitsPerSample[3] ?? 8;
    const redFormat = sampleFormats[0] ?? 1;
    const greenFormat = sampleFormats[1] ?? redFormat;
    const blueFormat = sampleFormats[2] ?? redFormat;
    const alphaFormat = sampleFormats[3] ?? 1;
    const redSample = Number(raster[rasterOffset] ?? 0);
    const greenSample = Number(raster[rasterOffset + 1] ?? redSample);
    const blueSample = Number(raster[rasterOffset + 2] ?? redSample);
    const alphaSample = Number(raster[rasterOffset + 3] ?? 255);
    rgba[rgbaOffset] = normalizeSampleToByte(redSample, redBits, redFormat);
    rgba[rgbaOffset + 1] = normalizeSampleToByte(greenSample, greenBits, greenFormat);
    rgba[rgbaOffset + 2] = normalizeSampleToByte(blueSample, blueBits, blueFormat);
    rgba[rgbaOffset + 3] =
      channelCount >= 4
        ? normalizeSampleToByte(alphaSample, alphaBits, alphaFormat)
        : 255;
  }
  return rgba;
}

function computeRasterValueWindow(
  raster: ArrayLike<number>,
  lowPercentile = 0.005,
  highPercentile = 0.995,
) {
  const values: number[] = [];
  let minValue = Number.POSITIVE_INFINITY;
  let maxValue = Number.NEGATIVE_INFINITY;
  const stride = Math.max(1, Math.floor(raster.length / 65536));

  for (let index = 0; index < raster.length; index += stride) {
    const value = Number(raster[index]);
    if (!Number.isFinite(value)) continue;
    values.push(value);
    minValue = Math.min(minValue, value);
    maxValue = Math.max(maxValue, value);
  }

  if (!values.length) {
    return { low: 0, high: 1 };
  }

  values.sort((left, right) => left - right);
  const clampedLowPercentile = clamp(lowPercentile, 0, 1);
  const clampedHighPercentile = clamp(highPercentile, clampedLowPercentile, 1);
  const lowIndex = Math.min(
    values.length - 1,
    Math.max(0, Math.floor((values.length - 1) * clampedLowPercentile)),
  );
  const highIndex = Math.min(
    values.length - 1,
    Math.max(lowIndex, Math.floor((values.length - 1) * clampedHighPercentile)),
  );
  let low = values[lowIndex] ?? minValue;
  let high = values[highIndex] ?? maxValue;

  if (!(high > low)) {
    low = minValue;
    high = maxValue;
  }
  if (!(high > low)) {
    return { low, high: low + 1 };
  }
  return { low, high };
}

export function packWindowedGrayscaleRasterToRgba(params: {
  raster: ArrayLike<number>;
  width: number;
  height: number;
  photometric: number;
}) {
  const { raster, width, height, photometric } = params;
  const area = width * height;
  const rgba = new Uint8Array(area * 4);
  const { low, high } = computeRasterValueWindow(raster);
  const scale = high > low ? 255 / (high - low) : 1;

  for (let index = 0; index < area; index += 1) {
    const sample = Number(raster[index] ?? low);
    let value = Math.round((sample - low) * scale);
    value = Math.round(clamp(value, 0, 255));
    if (photometric === 0) {
      value = 255 - value;
    }
    const rgbaOffset = index * 4;
    rgba[rgbaOffset] = value;
    rgba[rgbaOffset + 1] = value;
    rgba[rgbaOffset + 2] = value;
    rgba[rgbaOffset + 3] = 255;
  }

  return rgba;
}

function flattenTiffIfds(ifds: any[]) {
  const pages: any[] = [];
  const queue = [...ifds];
  while (queue.length) {
    const current = queue.shift();
    if (!current) continue;
    pages.push(current);
    if (Array.isArray(current.subIFD)) {
      queue.push(...current.subIFD);
    }
  }
  return pages;
}

function isVisibleRgbaBuffer(rgba: Uint8Array) {
  for (let index = 3; index < rgba.length; index += 4) {
    if (rgba[index] !== 0) return true;
  }
  return false;
}

function extractPackedUnsignedSample(
  data: Uint8Array,
  bitOffset: number,
  bitsPerSample: number,
) {
  let value = 0;
  for (let bit = 0; bit < bitsPerSample; bit += 1) {
    const absoluteBit = bitOffset + bit;
    const byteIndex = Math.floor(absoluteBit / 8);
    const bitInByte = 7 - (absoluteBit % 8);
    const byte = data[byteIndex] ?? 0;
    value = (value << 1) | ((byte >> bitInByte) & 1);
  }
  return value;
}

function isGrayscaleTiffPage(ifd: any) {
  const samplesPerPixel = Number(ifd?.t277?.[0] ?? 1);
  const photometric = Number(ifd?.t262?.[0] ?? 1);
  return samplesPerPixel === 1 && (photometric === 0 || photometric === 1);
}

function shouldUseCustomGrayscaleDecode(ifd: any) {
  const bitsPerSample = Number(ifd?.t258?.[0] ?? 8);
  const sampleFormat = Number(ifd?.t339?.[0] ?? 1);
  if (!Number.isFinite(bitsPerSample) || bitsPerSample <= 0) return false;
  if (!Number.isFinite(sampleFormat) || sampleFormat < 1) return false;
  return sampleFormat !== 1 || bitsPerSample > 8 || bitsPerSample % 8 !== 0;
}

function decodedSampleIsLittleEndian(ifd: any, bitsPerSample: number) {
  if (bitsPerSample === 16) {
    return true;
  }
  return Boolean(ifd?.isLE);
}

function readByteAlignedUnsignedSample(
  data: Uint8Array,
  byteOffset: number,
  bitsPerSample: number,
  isLittleEndian: boolean,
) {
  const bytesPerSample = Math.ceil(bitsPerSample / 8);
  let value = 0;
  if (isLittleEndian) {
    for (let index = bytesPerSample - 1; index >= 0; index -= 1) {
      value = (value << 8) | (data[byteOffset + index] ?? 0);
    }
  } else {
    for (let index = 0; index < bytesPerSample; index += 1) {
      value = (value << 8) | (data[byteOffset + index] ?? 0);
    }
  }
  const unusedBits = bytesPerSample * 8 - bitsPerSample;
  return unusedBits > 0 ? value & (Math.pow(2, bitsPerSample) - 1) : value;
}

function readByteAlignedSampleValue(
  view: DataView,
  byteOffset: number,
  bitsPerSample: number,
  isLittleEndian: boolean,
  sampleFormat: number,
) {
  if (sampleFormat === 3) {
    if (bitsPerSample === 32) return view.getFloat32(byteOffset, isLittleEndian);
    if (bitsPerSample === 64) return view.getFloat64(byteOffset, isLittleEndian);
    return Number.NaN;
  }
  if (sampleFormat === 2) {
    if (bitsPerSample === 8) return view.getInt8(byteOffset);
    if (bitsPerSample === 16) return view.getInt16(byteOffset, isLittleEndian);
    if (bitsPerSample === 32) return view.getInt32(byteOffset, isLittleEndian);
    return Number.NaN;
  }
  if (bitsPerSample === 8) return view.getUint8(byteOffset);
  if (bitsPerSample === 16) return view.getUint16(byteOffset, isLittleEndian);
  if (bitsPerSample === 32) return view.getUint32(byteOffset, isLittleEndian);
  return Number.NaN;
}

function buildGrayscaleRgba(ifd: any, width: number, height: number) {
  const grayscale = extractGrayscaleSamples(ifd, width, height);
  if (!grayscale) return null;
  return Uint8Array.from(
    renderSourceIntensityImageData({
      sourceIntensityData: grayscale.sampleValues,
      width,
      height,
      displayRange: computeSourceAutoDisplayRange(grayscale.sampleValues, 0.005, 0.995),
      sourcePhotometric: grayscale.photometric,
    }).data,
  );
}

function extractGrayscaleSamples(
  ifd: any,
  width: number,
  height: number,
): { sampleValues: Float32Array; min: number; max: number; photometric: number } | null {
  const source = ifd?.data;
  if (!(source instanceof Uint8Array)) return null;
  const bitsPerSample = Number(ifd?.t258?.[0] ?? 8);
  const samplesPerPixel = Number(ifd?.t277?.[0] ?? 1);
  const photometric = Number(ifd?.t262?.[0] ?? 1);
  const sampleFormat = Number(ifd?.t339?.[0] ?? 1);
  if (!Number.isFinite(bitsPerSample) || bitsPerSample <= 0) return null;
  if (!Number.isFinite(samplesPerPixel) || samplesPerPixel !== 1) return null;
  if (photometric !== 0 && photometric !== 1) return null;

  const area = width * height;
  const rowStrideBytes = Math.ceil((width * bitsPerSample) / 8);
  const byteAligned = bitsPerSample % 8 === 0;
  const isLittleEndian = decodedSampleIsLittleEndian(ifd, bitsPerSample);
  const dataView = new DataView(
    source.buffer,
    source.byteOffset,
    source.byteLength,
  );
  let minValue = Number.POSITIVE_INFINITY;
  let maxValue = Number.NEGATIVE_INFINITY;
  const sampleValues = new Float32Array(area);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sampleIndex = y * width + x;
      const sample = byteAligned
        ? readByteAlignedSampleValue(
            dataView,
            y * rowStrideBytes + x * (bitsPerSample / 8),
            bitsPerSample,
            isLittleEndian,
            sampleFormat,
          )
        : sampleFormat === 1
          ? extractPackedUnsignedSample(
              source,
              y * rowStrideBytes * 8 + x * bitsPerSample,
              bitsPerSample,
            )
          : Number.NaN;
      if (!Number.isFinite(sample)) return null;
      sampleValues[sampleIndex] = sample;
      minValue = Math.min(minValue, sample);
      maxValue = Math.max(maxValue, sample);
    }
  }

  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) return null;
  return { sampleValues, min: minValue, max: maxValue, photometric };
}

function loadHtmlImage(sourceUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Unable to open the selected gel image."));
    image.src = sourceUrl;
  });
}

async function readBrowserRenderableImage(file: File): Promise<GelLoadedImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadHtmlImage(objectUrl);
    const canvas = createCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas preview is unavailable in this browser.");
    context.drawImage(image, 0, 0);
    return {
      fileName: file.name,
      mimeType: file.type || guessMimeTypeFromExtension(file.name),
      sourceExtension: file.name.split(".").pop()?.toLowerCase() || "",
      width: canvas.width,
      height: canvas.height,
      imageData: context.getImageData(0, 0, canvas.width, canvas.height),
      sourceIntensityRange: { min: 0, max: 255 },
      sourcePhotometric: 1,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function readTiffLikeImage(file: File): Promise<GelLoadedImage> {
  const sourceBuffer = await file.arrayBuffer();
  const ifds = UTIF.decode(sourceBuffer);
  if (!ifds.length) {
    throw new Error("BenchOS could not decode that TIFF or GEL file.");
  }

  const rankedIfds = flattenTiffIfds(ifds).sort((left, right) => {
    const leftWidth = Number(left?.t256?.[0] ?? left?.width ?? 0);
    const leftHeight = Number(left?.t257?.[0] ?? left?.height ?? 0);
    const rightWidth = Number(right?.t256?.[0] ?? right?.width ?? 0);
    const rightHeight = Number(right?.t257?.[0] ?? right?.height ?? 0);
    return rightWidth * rightHeight - leftWidth * leftHeight;
  });

  let resolvedWidth = 0;
  let resolvedHeight = 0;
  let resolvedRgba: Uint8Array | null = null;
  let resolvedSourceIntensityData: Float32Array | null = null;
  let resolvedSourceIntensityRange: GelSourceIntensityRange | null = null;
  let resolvedSourcePhotometric: number | null = null;
  let decodeError: Error | null = null;

  for (const ifd of rankedIfds) {
    try {
      UTIF.decodeImage(sourceBuffer, ifd, ifds);
      const width = Number(ifd.width ?? ifd.t256?.[0] ?? 0);
      const height = Number(ifd.height ?? ifd.t257?.[0] ?? 0);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        continue;
      }
      const grayscalePage = isGrayscaleTiffPage(ifd);
      const grayscaleSource = grayscalePage ? extractGrayscaleSamples(ifd, width, height) : null;
      let rgba =
        grayscalePage && shouldUseCustomGrayscaleDecode(ifd)
          ? buildGrayscaleRgba(ifd, width, height)
          : UTIF.toRGBA8(ifd);
      if (
        rgba instanceof Uint8Array &&
        rgba.length === width * height * 4 &&
        !isVisibleRgbaBuffer(rgba)
      ) {
        rgba = grayscalePage ? buildGrayscaleRgba(ifd, width, height) ?? rgba : rgba;
      }
      if (!(rgba instanceof Uint8Array) || rgba.length !== width * height * 4) {
        continue;
      }
      resolvedWidth = width;
      resolvedHeight = height;
      resolvedRgba = rgba;
      resolvedSourceIntensityData = grayscaleSource?.sampleValues ?? null;
      resolvedSourceIntensityRange =
        grayscaleSource ? { min: grayscaleSource.min, max: grayscaleSource.max } : null;
      resolvedSourcePhotometric = grayscaleSource?.photometric ?? null;
      break;
    } catch (error) {
      decodeError =
        error instanceof Error
          ? error
          : new Error("BenchOS could not decode a TIFF image frame.");
    }
  }

  if (!resolvedRgba || resolvedWidth <= 0 || resolvedHeight <= 0) {
    throw decodeError ?? new Error("BenchOS could not find a displayable TIFF image page.");
  }

  return {
    fileName: file.name,
    mimeType: file.type || guessMimeTypeFromExtension(file.name),
    sourceExtension: file.name.split(".").pop()?.toLowerCase() || "",
    width: resolvedWidth,
    height: resolvedHeight,
    imageData: new ImageData(new Uint8ClampedArray(resolvedRgba), resolvedWidth, resolvedHeight),
    sourceIntensityData: resolvedSourceIntensityData,
    sourceIntensityRange: resolvedSourceIntensityRange,
    sourcePhotometric: resolvedSourcePhotometric,
  };
}

async function readStandardTiffImage(file: File): Promise<GelLoadedImage> {
  const sourceBuffer = await file.arrayBuffer();
  const tiff = await fromGeoTiffArrayBuffer(sourceBuffer);
  const imageCount = await tiff.getImageCount();
  const images = await Promise.all(
    Array.from({ length: imageCount }, (_, index) => tiff.getImage(index)),
  );
  if (!images.length) {
    throw new Error("BenchOS could not decode that TIFF file.");
  }

  const rankedImages = [...images].sort((left, right) => scoreGeoTiffImage(right) - scoreGeoTiffImage(left));

  let resolvedWidth = 0;
  let resolvedHeight = 0;
  let resolvedRgba: Uint8Array | null = null;
  let resolvedSourceIntensityData: Float32Array | null = null;
  let resolvedSourceIntensityRange: GelSourceIntensityRange | null = null;
  let resolvedSourcePhotometric: number | null = null;
  let decodeError: Error | null = null;

  for (const image of rankedImages) {
    try {
      const width = Number(image?.getWidth?.() ?? 0);
      const height = Number(image?.getHeight?.() ?? 0);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        continue;
      }

      const photometric = Number(image?.fileDirectory?.getValue?.("PhotometricInterpretation") ?? 1);
      const samplesPerPixel = Number(image?.getSamplesPerPixel?.() ?? 1);
      const grayscalePage =
        samplesPerPixel === 1 && (photometric === 0 || photometric === 1);

      let nextRgba: Uint8Array | null = null;
      let nextSourceIntensityData: Float32Array | null = null;
      let nextSourceIntensityRange: GelSourceIntensityRange | null = null;
      let nextSourcePhotometric: number | null = null;
      if (grayscalePage) {
        const raster = await image.readRasters({ interleave: true, samples: [0] });
        nextSourceIntensityData =
          raster instanceof Float32Array ? raster : Float32Array.from(raster as ArrayLike<number>);
        const autoRange = computeSourceAutoDisplayRange(nextSourceIntensityData, 0.005, 0.995);
        const histogram = computeIntensityHistogram(nextSourceIntensityData, 96);
        nextSourceIntensityRange = { min: histogram.min, max: histogram.max };
        nextSourcePhotometric = photometric;
        nextRgba = Uint8Array.from(
          renderSourceIntensityImageData({
            sourceIntensityData: nextSourceIntensityData,
            width,
            height,
            displayRange: autoRange,
            sourcePhotometric: photometric,
          }).data,
        );
      }
      if (!grayscalePage) {
        const raster = await image.readRGB({ interleave: true, enableAlpha: true });
        const channelCount = Math.max(1, Math.round(raster.length / Math.max(1, width * height)));
        if (channelCount < 3 || channelCount > 4) {
          continue;
        }
        nextRgba =
          raster instanceof Uint8Array || raster instanceof Uint8ClampedArray
            ? packByteInterleavedRasterToRgba(raster, width, height, channelCount)
            : packScaledInterleavedRasterToRgba({
                raster,
                width,
                height,
                channelCount,
                bitsPerSample: Array.from({ length: channelCount }, (_, index) =>
                  Number(image.getBitsPerSample(Math.min(index, image.getSamplesPerPixel() - 1)) ?? 8),
                ),
                sampleFormats: Array.from({ length: channelCount }, (_, index) =>
                  Number(image.getSampleFormat(Math.min(index, image.getSamplesPerPixel() - 1)) ?? 1),
                ),
              });
      }

      if (!(nextRgba instanceof Uint8Array) || nextRgba.length !== width * height * 4) {
        continue;
      }

      resolvedWidth = width;
      resolvedHeight = height;
      resolvedRgba = nextRgba;
      resolvedSourceIntensityData = nextSourceIntensityData;
      resolvedSourceIntensityRange = nextSourceIntensityRange;
      resolvedSourcePhotometric = nextSourcePhotometric;
      break;
    } catch (error) {
      decodeError =
        error instanceof Error
          ? error
          : new Error("BenchOS could not decode a TIFF image frame.");
    }
  }

  if (!resolvedRgba || resolvedWidth <= 0 || resolvedHeight <= 0) {
    throw decodeError ?? new Error("BenchOS could not find a displayable TIFF image page.");
  }

  return {
    fileName: file.name,
    mimeType: file.type || guessMimeTypeFromExtension(file.name),
    sourceExtension: file.name.split(".").pop()?.toLowerCase() || "",
    width: resolvedWidth,
    height: resolvedHeight,
    imageData: new ImageData(new Uint8ClampedArray(resolvedRgba), resolvedWidth, resolvedHeight),
    sourceIntensityData: resolvedSourceIntensityData,
    sourceIntensityRange: resolvedSourceIntensityRange,
    sourcePhotometric: resolvedSourcePhotometric,
  };
}

export async function loadGelImageFile(file: File): Promise<GelLoadedImage> {
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  if (extension === "tif" || extension === "tiff") {
    try {
      return await readStandardTiffImage(file);
    } catch {
      return readTiffLikeImage(file);
    }
  }
  if (extension === "gel") {
    return readTiffLikeImage(file);
  }
  return readBrowserRenderableImage(file);
}

export function renderGelVariantToCanvas(params: {
  image: GelLoadedImage;
  display: GelDisplaySettings;
  displayRange?: GelDisplayRange | null;
  annotations: GelAnnotation[];
  variant: GelExportVariant;
}) {
  const { image, display, displayRange, annotations, variant } = params;
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Canvas export is unavailable in this browser.");
  }
  const baseImage =
    variant === "raw"
      ? image.imageData
      : applyDisplaySettingsToImageData(
          image.sourceIntensityData && displayRange
            ? renderSourceIntensityImageData({
                sourceIntensityData: image.sourceIntensityData,
                width: image.width,
                height: image.height,
                displayRange,
                sourcePhotometric: image.sourcePhotometric,
              })
            : image.imageData,
          display,
          image.sourceIntensityData ? null : displayRange,
        );
  context.putImageData(baseImage, 0, 0);
  if (variant === "annotated") {
    drawAnnotationsOnCanvas(context, annotations, image.width, image.height);
  }
  return canvas;
}

function annotationStrokeWidth(annotation: GelAnnotation, width: number, height: number) {
  if (annotation.kind === "line" || annotation.kind === "box") {
    return Math.max(1, annotation.strokeWidth * ((width + height) / 1800));
  }
  return 1;
}

function wrapText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const rawLines = text.split(/\r?\n/);
  const lines: string[] = [];
  rawLines.forEach((rawLine) => {
    const words = rawLine.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      return;
    }
    let currentLine = words[0];
    for (let index = 1; index < words.length; index += 1) {
      const candidate = `${currentLine} ${words[index]}`;
      if (context.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = words[index];
      }
    }
    lines.push(currentLine);
  });
  return lines;
}

export function drawAnnotationsOnCanvas(
  context: CanvasRenderingContext2D,
  annotations: GelAnnotation[],
  width: number,
  height: number,
) {
  annotations.forEach((annotation) => {
    if (annotation.kind === "line") {
      context.save();
      context.strokeStyle = annotation.color;
      context.lineWidth = annotationStrokeWidth(annotation, width, height);
      context.beginPath();
      context.moveTo(annotation.x1 * width, annotation.y1 * height);
      context.lineTo(annotation.x2 * width, annotation.y2 * height);
      context.stroke();
      if (annotation.label.trim()) {
        const labelX = ((annotation.x1 + annotation.x2) * width) / 2;
        const labelY = ((annotation.y1 + annotation.y2) * height) / 2 - 10;
        context.fillStyle = "rgba(255,255,255,0.8)";
        context.fillRect(labelX - 34, labelY - 12, 68, 18);
        context.fillStyle = annotation.color;
        context.font = `${Math.max(12, Math.round(height * 0.022))}px var(--font-sans, sans-serif)`;
        context.textAlign = "center";
        context.fillText(annotation.label, labelX, labelY + 1);
      }
      context.restore();
      return;
    }

    const x = annotation.x * width;
    const y = annotation.y * height;
    const boxWidth = annotation.width * width;
    const boxHeight = annotation.height * height;
    context.save();
    context.translate(x + boxWidth / 2, y + boxHeight / 2);
    context.rotate((annotation.rotation * Math.PI) / 180);

    if (annotation.kind === "box") {
      context.strokeStyle = annotation.color;
      context.lineWidth = annotationStrokeWidth(annotation, width, height);
      context.strokeRect(-boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
      if (annotation.label.trim()) {
        context.fillStyle = annotation.color;
        context.font = `${Math.max(12, Math.round(height * 0.022))}px var(--font-sans, sans-serif)`;
        context.textAlign = "left";
        context.fillText(annotation.label, -boxWidth / 2, -boxHeight / 2 - 6);
      }
      context.restore();
      return;
    }

    context.fillStyle = annotation.background;
    context.strokeStyle = "rgba(15, 23, 42, 0.18)";
    context.lineWidth = 1;
    context.fillRect(-boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
    context.strokeRect(-boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
    context.fillStyle = annotation.color;
    context.font = `${annotation.fontSize}px var(--font-sans, sans-serif)`;
    context.textAlign = "left";
    context.textBaseline = "top";
    const textPadding = Math.max(6, boxHeight * 0.12);
    const lines = wrapText(context, annotation.text, Math.max(8, boxWidth - textPadding * 2));
    const lineHeight = annotation.fontSize * 1.2;
    lines.forEach((line, index) => {
      context.fillText(
        line,
        -boxWidth / 2 + textPadding,
        -boxHeight / 2 + textPadding + lineHeight * index,
      );
    });
    context.restore();
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("BenchOS could not generate that export file."));
    }, type, quality);
  });
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSvgExportMarkup(params: {
  image: GelLoadedImage;
  display: GelDisplaySettings;
  displayRange?: GelDisplayRange | null;
  annotations: GelAnnotation[];
  variant: GelExportVariant;
}) {
  const backgroundVariant = params.variant === "annotated" ? "adjusted" : params.variant;
  const backgroundCanvas = renderGelVariantToCanvas({
    image: params.image,
    display: params.display,
    displayRange: params.displayRange,
    annotations: [],
    variant: backgroundVariant,
  });
  const backgroundDataUrl = backgroundCanvas.toDataURL("image/png");
  const overlayMarkup =
    params.variant === "annotated"
      ? params.annotations
          .map((annotation) => {
            if (annotation.kind === "line") {
              return `<g>
  <line x1="${(annotation.x1 * params.image.width).toFixed(2)}" y1="${(annotation.y1 * params.image.height).toFixed(2)}" x2="${(annotation.x2 * params.image.width).toFixed(2)}" y2="${(annotation.y2 * params.image.height).toFixed(2)}" stroke="${escapeXml(annotation.color)}" stroke-width="${annotation.strokeWidth.toFixed(2)}" />
  ${
    annotation.label.trim()
      ? `<text x="${(((annotation.x1 + annotation.x2) * params.image.width) / 2).toFixed(2)}" y="${((((annotation.y1 + annotation.y2) * params.image.height) / 2) - 8).toFixed(2)}" font-size="${Math.max(12, Math.round(params.image.height * 0.022))}" text-anchor="middle" fill="${escapeXml(annotation.color)}">${escapeXml(annotation.label)}</text>`
      : ""
  }
</g>`;
            }
            const x = annotation.x * params.image.width;
            const y = annotation.y * params.image.height;
            const boxWidth = annotation.width * params.image.width;
            const boxHeight = annotation.height * params.image.height;
            const centerX = x + boxWidth / 2;
            const centerY = y + boxHeight / 2;
            const transform = `rotate(${annotation.rotation.toFixed(2)} ${centerX.toFixed(2)} ${centerY.toFixed(2)})`;
            if (annotation.kind === "box") {
              return `<g transform="${transform}">
  <rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${boxWidth.toFixed(2)}" height="${boxHeight.toFixed(2)}" fill="none" stroke="${escapeXml(annotation.color)}" stroke-width="${annotation.strokeWidth.toFixed(2)}" />
  ${
    annotation.label.trim()
      ? `<text x="${x.toFixed(2)}" y="${Math.max(14, y - 6).toFixed(2)}" font-size="${Math.max(12, Math.round(params.image.height * 0.022))}" fill="${escapeXml(annotation.color)}">${escapeXml(annotation.label)}</text>`
      : ""
  }
</g>`;
            }
            const textLines = annotation.text.split(/\r?\n/);
            return `<g transform="${transform}">
  <rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${boxWidth.toFixed(2)}" height="${boxHeight.toFixed(2)}" fill="${escapeXml(annotation.background)}" stroke="rgba(15,23,42,0.18)" stroke-width="1" />
  <text x="${(x + 10).toFixed(2)}" y="${(y + annotation.fontSize + 2).toFixed(2)}" font-size="${annotation.fontSize}" fill="${escapeXml(annotation.color)}">${textLines
    .map((line, index) =>
      `<tspan x="${(x + 10).toFixed(2)}" dy="${index === 0 ? 0 : annotation.fontSize * 1.2}">${escapeXml(line || " ")}</tspan>`,
    )
    .join("")}</text>
</g>`;
          })
          .join("\n")
      : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${params.image.width}" height="${params.image.height}" viewBox="0 0 ${params.image.width} ${params.image.height}">
  <image href="${backgroundDataUrl}" width="${params.image.width}" height="${params.image.height}" />
  ${overlayMarkup}
</svg>`;
}

function encodeAscii(value: string) {
  return new TextEncoder().encode(value);
}

function concatPdfChunks(chunks: PdfBinaryChunk[]) {
  const normalized = chunks.map((chunk) =>
    typeof chunk === "string" ? encodeAscii(chunk) : chunk,
  );
  const totalSize = normalized.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(totalSize);
  let offset = 0;
  normalized.forEach((chunk) => {
    output.set(chunk, offset);
    offset += chunk.length;
  });
  return output;
}

function buildSingleImagePdf(jpegBytes: Uint8Array, imageWidth: number, imageHeight: number) {
  const maxPageWidth = 612;
  const maxPageHeight = 792;
  let pageWidth = maxPageWidth;
  let pageHeight = (imageHeight / Math.max(1, imageWidth)) * pageWidth;
  if (pageHeight > maxPageHeight) {
    pageHeight = maxPageHeight;
    pageWidth = (imageWidth / Math.max(1, imageHeight)) * pageHeight;
  }
  const drawWidth = pageWidth;
  const drawHeight = pageHeight;

  const contentStream = `q\n${drawWidth.toFixed(2)} 0 0 ${drawHeight.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
  const objects: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const pushObject = (textBeforeStream: string, stream?: Uint8Array | string, textAfterStream = "") => {
    const content =
      stream == null
        ? concatPdfChunks([textBeforeStream, textAfterStream])
        : concatPdfChunks([textBeforeStream, "stream\n", stream, "\nendstream\n", textAfterStream]);
    objects.push(content);
    offsets.push(cursor);
    cursor += content.length;
  };

  pushObject("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  pushObject("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  pushObject(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] /Resources << /ProcSet [/PDF /ImageC] /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );
  pushObject(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\n`,
    jpegBytes,
    "endobj\n",
  );
  pushObject(
    `5 0 obj\n<< /Length ${contentStream.length} >>\n`,
    contentStream,
    "endobj\n",
  );

  const header = encodeAscii("%PDF-1.3\n");
  const body = concatPdfChunks(objects);
  const xrefOffset = header.length + body.length;
  const xrefEntries = [`0000000000 65535 f \n`];
  let runningOffset = header.length;
  objects.forEach((objectBytes) => {
    xrefEntries.push(`${String(runningOffset).padStart(10, "0")} 00000 n \n`);
    runningOffset += objectBytes.length;
  });
  const xref = `xref\n0 ${objects.length + 1}\n${xrefEntries.join("")}`;
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return concatPdfChunks([header, body, xref, trailer]);
}

function guessMimeTypeFromExtension(fileName: string) {
  const extension = fileName.split(".").pop()?.toLowerCase() || "";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "svg") return "image/svg+xml";
  if (extension === "tif" || extension === "tiff" || extension === "gel") return "image/tiff";
  return "application/octet-stream";
}

export async function buildGelExportFile(params: {
  image: GelLoadedImage;
  display: GelDisplaySettings;
  displayRange?: GelDisplayRange | null;
  annotations: GelAnnotation[];
  variant: GelExportVariant;
  format: GelExportFormat;
}) {
  const baseName = sanitizeGelBaseName(params.image.fileName);
  if (params.format === "svg") {
    const svgMarkup = buildSvgExportMarkup(params);
    return new File([svgMarkup], `${baseName}-${params.variant}.svg`, {
      type: "image/svg+xml",
    });
  }

  const canvas = renderGelVariantToCanvas(params);

  if (params.format === "pdf") {
    const jpegBlob = await canvasToBlob(canvas, "image/jpeg", 0.94);
    const pdfBytes = buildSingleImagePdf(
      new Uint8Array(await jpegBlob.arrayBuffer()),
      canvas.width,
      canvas.height,
    );
    return new File([pdfBytes], `${baseName}-${params.variant}.pdf`, {
      type: "application/pdf",
    });
  }

  const mimeType = params.format === "png" ? "image/png" : "image/jpeg";
  const blob = await canvasToBlob(canvas, mimeType, params.format === "jpeg" ? 0.94 : undefined);
  return new File([blob], `${baseName}-${params.variant}.${params.format === "jpeg" ? "jpg" : "png"}`, {
    type: mimeType,
  });
}

export function downloadFile(file: File) {
  const objectUrl = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}
