/**
 * Shared OMR Image Normalization & EXIF Preprocessing Pipeline.
 * Used identically across Desktop Upload, Mobile Upload, Mobile Live Camera,
 * Batch Image/PDF Grader, and Google Drive imports.
 */

export interface UnifiedDecodedPayload {
  imageData: { data: Uint8ClampedArray; width: number; height: number };
  previewImage: { dataUrl: string; width: number; height: number };
  meta: {
    exifOrientation: number;
    wasExifManuallyApplied: boolean;
    originalWidth: number;
    originalHeight: number;
    normalizedWidth: number;
    normalizedHeight: number;
  };
}

export interface JpegHeaderInfo {
  orientation: number; // 1..8
  sofWidth: number | null;
  sofHeight: number | null;
}

/**
 * Pure-TS JPEG EXIF Orientation + SOF dimension reader.
 * Scans APP1 (0xFFE1) Exif IFD0 for Tag 0x0112 (Orientation) and SOF0/SOF2 for raw coded dimensions.
 */
export function parseJpegHeaderInfo(bytes: Uint8Array): JpegHeaderInfo {
  const result: JpegHeaderInfo = { orientation: 1, sofWidth: null, sofHeight: null };
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return result;
  }

  let offset = 2;
  const len = bytes.length;

  while (offset + 4 <= len) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    // Skip padding 0xFF bytes
    while (offset < len && bytes[offset] === 0xff) offset++;
    if (offset >= len) break;

    const marker = bytes[offset];
    offset++;

    // EOI (0xD9) or SOS (0xDA) ends metadata headers
    if (marker === 0xd9 || marker === 0xda) break;
    // Standalone markers without length
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > len) break;

    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > len) break;

    // APP1 (Exif)
    if (marker === 0xe1 && segLen >= 10) {
      if (
        bytes[offset + 2] === 0x45 && // E
        bytes[offset + 3] === 0x78 && // x
        bytes[offset + 4] === 0x69 && // i
        bytes[offset + 5] === 0x66 && // f
        bytes[offset + 6] === 0x00 &&
        bytes[offset + 7] === 0x00
      ) {
        const tiffStart = offset + 8;
        const tiffEnd = offset + segLen;
        const parsedOrient = readTiffOrientation(bytes, tiffStart, tiffEnd);
        if (parsedOrient >= 1 && parsedOrient <= 8) {
          result.orientation = parsedOrient;
        }
      }
    }

    // SOF0 (0xC0), SOF1 (0xC1), SOF2 (0xC2) -> raw coded frame width/height before EXIF rotation
    if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && segLen >= 7) {
      result.sofHeight = (bytes[offset + 3] << 8) | bytes[offset + 4];
      result.sofWidth = (bytes[offset + 5] << 8) | bytes[offset + 6];
    }

    offset += segLen;
  }

  return result;
}

function readTiffOrientation(bytes: Uint8Array, tiffStart: number, tiffEnd: number): number {
  if (tiffStart + 8 > tiffEnd) return 1;

  const isLittle = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
  const isBig = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d;
  if (!isLittle && !isBig) return 1;

  const readU16 = (pos: number): number => {
    if (pos + 2 > tiffEnd) return 0;
    return isLittle ? bytes[pos] | (bytes[pos + 1] << 8) : (bytes[pos] << 8) | bytes[pos + 1];
  };

  const readU32 = (pos: number): number => {
    if (pos + 4 > tiffEnd) return 0;
    return isLittle
      ? (bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16) | (bytes[pos + 3] << 24)) >>> 0
      : ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
  };

  if (readU16(tiffStart + 2) !== 0x002a) return 1;
  const ifd0Offset = readU32(tiffStart + 4);
  const ifdStart = tiffStart + ifd0Offset;
  if (ifdStart + 2 > tiffEnd) return 1;

  const entries = readU16(ifdStart);
  for (let i = 0; i < entries; i++) {
    const entryPos = ifdStart + 2 + i * 12;
    if (entryPos + 12 > tiffEnd) break;
    const tag = readU16(entryPos);
    if (tag === 0x0112) {
      const val = readU16(entryPos + 8);
      return val >= 1 && val <= 8 ? val : 1;
    }
  }
  return 1;
}

/**
 * Pure-TS pixel-exact EXIF Orientation (1..8) transformer for RGBA buffers.
 * Works identically in Node.js test harnesses and browser fallback paths.
 */
export function applyExifOrientationToRgba(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  orientation: number
): { data: Uint8ClampedArray; width: number; height: number } {
  if (orientation <= 1 || orientation > 8) {
    return { data: src, width: srcW, height: srcH };
  }

  const swapDims = orientation >= 5;
  const dstW = swapDims ? srcH : srcW;
  const dstH = swapDims ? srcW : srcH;
  const dst = new Uint8ClampedArray(dstW * dstH * 4);

  for (let sy = 0; sy < srcH; sy++) {
    for (let sx = 0; sx < srcW; sx++) {
      let dx = sx;
      let dy = sy;
      switch (orientation) {
        case 2: // flip X
          dx = srcW - 1 - sx;
          dy = sy;
          break;
        case 3: // 180 deg
          dx = srcW - 1 - sx;
          dy = srcH - 1 - sy;
          break;
        case 4: // flip Y
          dx = sx;
          dy = srcH - 1 - sy;
          break;
        case 5: // transpose
          dx = sy;
          dy = sx;
          break;
        case 6: // 90 deg CW
          dx = srcH - 1 - sy;
          dy = sx;
          break;
        case 7: // transverse
          dx = srcH - 1 - sy;
          dy = srcW - 1 - sx;
          break;
        case 8: // 270 deg CW (90 CCW)
          dx = sy;
          dy = srcW - 1 - sx;
          break;
      }
      const sp = (sy * srcW + sx) * 4;
      const dp = (dy * dstW + dx) * 4;
      dst[dp] = src[sp];
      dst[dp + 1] = src[sp + 1];
      dst[dp + 2] = src[sp + 2];
      dst[dp + 3] = src[sp + 3];
    }
  }

  return { data: dst, width: dstW, height: dstH };
}

/**
 * Applies EXIF transform matrix to a 2D canvas context before drawImage(img, 0, 0, drawW, drawH).
 */
function configureCanvasForExifTransform(
  ctx: CanvasRenderingContext2D,
  orientation: number,
  targetW: number,
  targetH: number
) {
  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, targetW, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, targetW, targetH);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, targetH);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, targetW, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, targetW, targetH);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, targetH);
      break;
    default:
      break;
  }
}

export function compressCanvasToArchivalJpeg(
  source: HTMLCanvasElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  maxSide = 1050,
  quality = 0.74
): { dataUrl: string; width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(1, srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));
  const c = document.createElement('canvas');
  c.width = targetW;
  c.height = targetH;
  const ctx = c.getContext('2d');
  if (!ctx) return { dataUrl: '', width: targetW, height: targetH };
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(source, 0, 0, targetW, targetH);
  let dataUrl = c.toDataURL('image/jpeg', quality);
  if (dataUrl.length > 260000) {
    dataUrl = c.toDataURL('image/jpeg', 0.52);
  }
  c.width = 0;
  c.height = 0;
  return { dataUrl, width: targetW, height: targetH };
}

/**
 * Decodes an uploaded/fetched image Blob (JPEG, PNG, WEBP) with deterministic EXIF orientation handling,
 * transparent-pixel white paper flattening, bounded downscaling (<=1600px), and archival JPEG generation.
 */
export async function decodeImageBlobToUnifiedPayload(
  blob: Blob,
  maxAnalysisSide = 1600
): Promise<UnifiedDecodedPayload> {
  if (!blob || blob.size === 0) {
    throw new Error('Tệp hình ảnh bị rỗng hoặc hỏng.');
  }

  let exifOrientation = 1;
  let sofW: number | null = null;
  let sofH: number | null = null;

  try {
    // Only need the first 128KB for EXIF + SOF headers
    const headSlice = blob.slice(0, Math.min(blob.size, 131072));
    const buf = await headSlice.arrayBuffer();
    const headerInfo = parseJpegHeaderInfo(new Uint8Array(buf));
    exifOrientation = headerInfo.orientation;
    sofW = headerInfo.sofWidth;
    sofH = headerInfo.sofHeight;
  } catch {
    // non-JPEG or unreadable header, continue safely with orientation = 1
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('Không thể giải mã tệp ảnh (định dạng không hỗ trợ hoặc tệp bị hỏng).'));
      el.src = url;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW < 100 || natH < 100) {
      throw new Error(`Kích thước ảnh quá nhỏ (${natW}×${natH}px) để nhận diện OMR.`);
    }

    // Check if the browser ALREADY applied EXIF orientation to <img>.
    // Modern Chrome/Safari/Firefox auto-orient <img> by default (`image-orientation: from-image`),
    // so when orientation >= 5 (90/270 deg), naturalWidth matches sofHeight and naturalHeight matches sofWidth.
    let needsManualExif = false;
    if (exifOrientation > 1) {
      if (exifOrientation >= 5 && sofW && sofH && sofW !== sofH) {
        // If browser kept coded orientation (natW === sofW), it did NOT auto-rotate.
        needsManualExif = natW === sofW && natH === sofH;
      } else if (exifOrientation >= 2 && exifOrientation <= 4) {
        // For 180° or mirrored EXIF, test via CSS computed imageOrientation when available
        const supportsAutoOrient =
          typeof window !== 'undefined' &&
          typeof CSS !== 'undefined' &&
          typeof CSS.supports === 'function' &&
          CSS.supports('image-orientation', 'from-image');
        needsManualExif = !supportsAutoOrient;
      }
    }

    const orientedW = needsManualExif && exifOrientation >= 5 ? natH : natW;
    const orientedH = needsManualExif && exifOrientation >= 5 ? natW : natH;

    const scale = Math.min(1, maxAnalysisSide / Math.max(orientedW, orientedH));
    const targetW = Math.max(120, Math.round(orientedW * scale));
    const targetH = Math.max(120, Math.round(orientedH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Không khởi tạo được bộ đệm xử lý ảnh.');
    }

    // White background ensures transparent PNG/WEBP remain bright paper-like for thresholding
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);

    ctx.save();
    if (needsManualExif) {
      configureCanvasForExifTransform(ctx, exifOrientation, targetW, targetH);
      const drawW = exifOrientation >= 5 ? targetH : targetW;
      const drawH = exifOrientation >= 5 ? targetW : targetH;
      ctx.drawImage(img, 0, 0, drawW, drawH);
    } else {
      ctx.drawImage(img, 0, 0, targetW, targetH);
    }
    ctx.restore();

    const rawImageData = ctx.getImageData(0, 0, targetW, targetH);
    const previewImage = compressCanvasToArchivalJpeg(canvas, targetW, targetH, 1050, 0.74);

    canvas.width = 0;
    canvas.height = 0;

    return {
      imageData: {
        data: rawImageData.data,
        width: rawImageData.width,
        height: rawImageData.height,
      },
      previewImage,
      meta: {
        exifOrientation,
        wasExifManuallyApplied: needsManualExif,
        originalWidth: natW,
        originalHeight: natH,
        normalizedWidth: targetW,
        normalizedHeight: targetH,
      },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Extracts a normalized full-resolution frame from an active camera <video> element
 * using the exact same canvas normalization contract as uploaded images.
 */
export function extractVideoFrameToUnifiedPayload(
  video: HTMLVideoElement,
  maxAnalysisSide = 1600,
  reusableCanvas?: HTMLCanvasElement | null
): UnifiedDecodedPayload | null {
  if (!video || video.readyState < 2 || video.videoWidth < 100 || video.videoHeight < 100) {
    return null;
  }

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.min(1, maxAnalysisSide / Math.max(vw, vh));
  const targetW = Math.max(160, Math.round(vw * scale));
  const targetH = Math.max(160, Math.round(vh * scale));

  const canvas = reusableCanvas || document.createElement('canvas');
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(video, 0, 0, targetW, targetH);

  const rawImageData = ctx.getImageData(0, 0, targetW, targetH);
  const previewImage = compressCanvasToArchivalJpeg(canvas, targetW, targetH, 1050, 0.74);

  if (!reusableCanvas) {
    canvas.width = 0;
    canvas.height = 0;
  }

  return {
    imageData: {
      data: rawImageData.data,
      width: rawImageData.width,
      height: rawImageData.height,
    },
    previewImage,
    meta: {
      exifOrientation: 1,
      wasExifManuallyApplied: false,
      originalWidth: vw,
      originalHeight: vh,
      normalizedWidth: targetW,
      normalizedHeight: targetH,
    },
  };
}
