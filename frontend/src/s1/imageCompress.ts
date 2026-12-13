/**
 * Evidence image compression and 1..5 tray boundary validator (A01, SPK-02).
 * Downscales large phone camera images to <= 1600px JPEG 0.78 when canvas decoding succeeds,
 * with a clean fallback for HEIC or headless runtimes.
 */

export const MIN_EVIDENCE_PHOTOS = 1;
export const MAX_EVIDENCE_PHOTOS = 5;
export const DEFAULT_MAX_DIMENSION = 1600;
export const DEFAULT_JPEG_QUALITY = 0.78;

export interface TrayCountValidation {
  ok: boolean;
  count: number;
  reason: "OK" | "EMPTY_TRAY" | "EXCEEDS_MAX_TRAY";
}

export interface CompressedEvidenceResult {
  blob: Blob;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  width: number | null;
  height: number | null;
  usedFallback: boolean;
  durationMs: number;
}

export function validateTrayCount(count: number): TrayCountValidation {
  if (!Number.isInteger(count) || count < MIN_EVIDENCE_PHOTOS) {
    return { ok: false, count, reason: "EMPTY_TRAY" };
  }
  if (count > MAX_EVIDENCE_PHOTOS) {
    return { ok: false, count, reason: "EXCEEDS_MAX_TRAY" };
  }
  return { ok: true, count, reason: "OK" };
}

export function resolveAllowedEvidenceMime(rawType: string, fileName = ""): string | null {
  const lower = rawType.trim().toLowerCase();
  if (lower === "image/jpg") {
    return "image/jpeg";
  }
  if (
    lower === "image/jpeg" ||
    lower === "image/png" ||
    lower === "image/webp" ||
    lower === "image/heic"
  ) {
    return lower;
  }
  if (lower === "") {
    const ext = fileName.trim().toLowerCase();
    if (ext.endsWith(".jpg") || ext.endsWith(".jpeg")) return "image/jpeg";
    if (ext.endsWith(".png")) return "image/png";
    if (ext.endsWith(".webp")) return "image/webp";
    if (ext.endsWith(".heic")) return "image/heic";
  }
  return null;
}

function loadHtmlImage(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("IMAGE_DECODE_FAILED"));
    img.src = objectUrl;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

export async function compressEvidenceImage(
  file: File,
  options?: { maxDimension?: number; quality?: number },
): Promise<CompressedEvidenceResult> {
  const startedAt = performance.now();
  const maxDim = options?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options?.quality ?? DEFAULT_JPEG_QUALITY;
  const allowedMime = resolveAllowedEvidenceMime(file.type, file.name);
  if (!allowedMime) {
    throw new Error(
      "UNSUPPORTED_EVIDENCE_TYPE: Select a JPEG, PNG, WebP, or HEIC photo to continue.",
    );
  }

  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return {
      blob: file,
      mimeType: allowedMime,
      originalBytes: file.size,
      compressedBytes: file.size,
      width: null,
      height: null,
      usedFallback: true,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await loadHtmlImage(objectUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (srcW <= 0 || srcH <= 0) {
      throw new Error("EMPTY_DIMENSIONS");
    }

    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("CANVAS_2D_UNAVAILABLE");
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const jpegBlob = await canvasToJpegBlob(canvas, quality);
    if (!jpegBlob || jpegBlob.size === 0) {
      throw new Error("CANVAS_ENCODE_FAILED");
    }

    return {
      blob: jpegBlob,
      mimeType: "image/jpeg",
      originalBytes: file.size,
      compressedBytes: jpegBlob.size,
      width: targetW,
      height: targetH,
      usedFallback: false,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  } catch {
    return {
      blob: file,
      mimeType: allowedMime,
      originalBytes: file.size,
      compressedBytes: file.size,
      width: null,
      height: null,
      usedFallback: true,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  } finally {
    if (objectUrl && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
