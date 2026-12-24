import QRCode from 'qrcode';

/**
 * ISO/IEC 18004 compliant QR Code Generator backed by the `qrcode` library.
 * Preserves the exact public API (`QRCodeEncoder` and `generateQRCodeDataUrl`)
 * so printed Plickers cards, virtual test cards, and projector QR links are
 * 100% readable by phone cameras, webcams, and jsQR.
 */
export class QRCodeEncoder {
  private readonly text: string;
  private readonly matrix: boolean[][];
  private readonly size: number;

  constructor(
    text: string,
    options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }
  ) {
    this.text = text;
    const qr = QRCode.create(text, {
      errorCorrectionLevel: options?.errorCorrectionLevel || 'M',
    });
    this.size = qr.modules.size;
    this.matrix = [];
    for (let r = 0; r < this.size; r++) {
      const row: boolean[] = [];
      for (let c = 0; c < this.size; c++) {
        row.push(Boolean(qr.modules.get(r, c)));
      }
      this.matrix.push(row);
    }
  }

  public getMatrix(): boolean[][] {
    return this.matrix.map((row) => [...row]);
  }

  public getSize(): number {
    return this.size;
  }

  public toDataURL(options?: {
    width?: number;
    margin?: number;
    dark?: string;
    light?: string;
  }): string {
    const width = options?.width || 256;
    const margin = options?.margin !== undefined ? options.margin : 4;
    const dark = options?.dark || '#000000';
    const light = options?.light || '#FFFFFF';

    const matrix = this.getMatrix();
    const moduleCount = this.size + margin * 2;
    const scale = Math.max(2, Math.floor(width / moduleCount));
    const canvasSize = moduleCount * scale;

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = canvasSize;
      canvas.height = canvasSize;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = light;
        ctx.fillRect(0, 0, canvasSize, canvasSize);

        ctx.fillStyle = dark;
        for (let r = 0; r < this.size; r++) {
          for (let c = 0; c < this.size; c++) {
            if (matrix[r][c]) {
              ctx.fillRect(
                (c + margin) * scale,
                (r + margin) * scale,
                scale,
                scale
              );
            }
          }
        }
        return canvas.toDataURL('image/png');
      }
    }

    // SVG fallback when DOM canvas is unavailable (e.g. SSR/Node)
    let rects = '';
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        if (matrix[r][c]) {
          rects += `<rect x="${c + margin}" y="${r + margin}" width="1" height="1" fill="${dark}" />`;
        }
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${moduleCount} ${moduleCount}" width="${width}" height="${width}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/>${rects}</svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }
}

/**
 * Convenience drop-in async QR data URL generator.
 */
export async function generateQRCodeDataUrl(
  text: string,
  options?: {
    width?: number;
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
    color?: { dark?: string; light?: string };
  }
): Promise<string> {
  const width = options?.width || 256;
  const margin = options?.margin !== undefined ? options.margin : 4;
  const dark = options?.color?.dark || '#000000';
  const light = options?.color?.light || '#FFFFFF';

  try {
    return await QRCode.toDataURL(text, {
      errorCorrectionLevel: options?.errorCorrectionLevel || 'M',
      width,
      margin,
      color: { dark, light },
    });
  } catch {
    const encoder = new QRCodeEncoder(text, {
      errorCorrectionLevel: options?.errorCorrectionLevel || 'M',
    });
    return encoder.toDataURL({ width, margin, dark, light });
  }
}
