/**
 * Barcode decoding behind an abstraction so the backend can be swapped
 * (e.g. a native ML Kit Tauri plugin) without touching the UI.
 * Current backend: ZXing — pure JS, runs locally in the WebView.
 * Photographs are decoded on-device and never uploaded.
 */
import { BarcodeFormat, DecodeHintType } from '@zxing/library';

export const SUPPORTED_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
];

export interface DecodedBarcode { text: string; format: string }

export interface LiveScanHandle {
  stop(): void;
  setTorch(on: boolean): Promise<boolean>;
  switchCamera(): Promise<boolean>;
}

export interface BarcodeDecoder {
  /** Decode every readable barcode in an image file (tries rotations). */
  decodeImageFile(file: File): Promise<DecodedBarcode[]>;
  /** Start live camera scanning; onResult fires per decoded frame. */
  startLive(video: HTMLVideoElement, onResult: (r: DecodedBarcode) => void): Promise<LiveScanHandle>;
}

const MAX_DIMENSION = 1600;

function drawToCanvas(source: CanvasImageSource, rotationDeg: number): HTMLCanvasElement {
  const s = source as any;
  const sw = s.displayWidth ?? s.naturalWidth ?? s.videoWidth ?? s.width;
  const sh = s.displayHeight ?? s.naturalHeight ?? s.videoHeight ?? s.height;
  const scale = Math.min(1, MAX_DIMENSION / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const swap = rotationDeg === 90 || rotationDeg === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotationDeg * Math.PI) / 180);
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  return canvas;
}

class ZxingDecoder implements BarcodeDecoder {
  async decodeImageFile(file: File): Promise<DecodedBarcode[]> {
    const { RGBLuminanceSource, BinaryBitmap, HybridBinarizer, MultiFormatReader } =
      await import('@zxing/library');
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      bitmap = await createImageBitmap(file);
    }
    const hints = new Map<DecodeHintType, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS],
      [DecodeHintType.TRY_HARDER, true],
    ]);
    const reader = new MultiFormatReader();
    const results: DecodedBarcode[] = [];
    const seen = new Set<string>();
    for (const rotation of [0, 90, 180, 270]) {
      if (results.length > 0 && rotation > 0) break;
      const canvas = drawToCanvas(bitmap, rotation);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      // RGBLuminanceSource expects a 1-byte-per-pixel luminance buffer when
      // given a Uint8ClampedArray — canvas RGBA quads must be converted first.
      const px = imageData.data;
      const lum = new Uint8ClampedArray(imageData.width * imageData.height);
      for (let i = 0, j = 0; i < px.length; i += 4, j++) {
        lum[j] = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
      }
      const luminance = new RGBLuminanceSource(lum, imageData.width, imageData.height);
      try {
        const result = reader.decode(new BinaryBitmap(new HybridBinarizer(luminance)), hints);
        const text = result.getText();
        const key = `${result.getBarcodeFormat()}:${text}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ text, format: BarcodeFormat[result.getBarcodeFormat()] });
        }
      } catch { /* not found at this rotation */ }
    }
    bitmap.close?.();
    if (results.length === 0) {
      throw new Error('No barcode found in that image. Try a sharper photo with the barcode flat and well lit.');
    }
    return results;
  }

  async startLive(video: HTMLVideoElement, onResult: (r: DecodedBarcode) => void): Promise<LiveScanHandle> {
    const { BrowserMultiFormatReader } = await import('@zxing/browser');
    const hints = new Map<DecodeHintType, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS],
    ]);
    const reader = new BrowserMultiFormatReader(hints);
    let facing: 'environment' | 'user' = 'environment';
    let stopped = false;
    let torchOn = false;
    let controls: { stop: () => void } | undefined;

    const start = async () => {
      controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        video,
        (result, _err, ctrl) => {
          if (stopped || !result) return;
          onResult({ text: result.getText(), format: BarcodeFormat[result.getBarcodeFormat()] });
          ctrl.stop();
        },
      );
    };

    await start();
    const track = () => (video.srcObject as MediaStream | null)?.getVideoTracks?.()[0];

    const setTorch = async (on: boolean): Promise<boolean> => {
      const t = track() as any;
      if (!t?.applyConstraints || !t.getCapabilities?.().torch) return false;
      try { await t.applyConstraints({ advanced: [{ torch: on }] }); torchOn = on; return true; }
      catch { return false; }
    };

    return {
      stop() { stopped = true; try { controls?.stop(); } catch { /* already stopped */ } },
      setTorch,
      async switchCamera(): Promise<boolean> {
        try {
          const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
          if (devices.length < 2) return false;
          facing = facing === 'environment' ? 'user' : 'environment';
          stopped = false;
          try { controls?.stop(); } catch { /* already stopped */ }
          await start();
          if (torchOn) await setTorch(true);
          return true;
        } catch { return false; }
      },
    };
  }
}

let decoder: BarcodeDecoder | null = null;
/** Lazily constructs the ZXing backend (keeps zxing out of the initial bundle). */
export function getBarcodeDecoder(): BarcodeDecoder {
  decoder ??= new ZxingDecoder();
  return decoder;
}
