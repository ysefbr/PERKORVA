/**
 * QR camera reader (plan §2: BarcodeDetector with an @zxing/browser fallback). The page owns the
 * <video>; this module owns the stream, the decode loop and the torch. zxing loads only when the
 * browser has no BarcodeDetector, so it never weighs on the main bundle.
 */
interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = (new (opts: { formats: string[] }) => BarcodeDetectorLike) & { getSupportedFormats?: () => Promise<string[]> };

export type CameraError = 'denied' | 'unavailable';

export interface Camera {
  stop(): void;
  torchAvailable: boolean;
  setTorch(on: boolean): Promise<void>;
}

async function nativeDetector(): Promise<BarcodeDetectorLike | null> {
  const Ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    const formats = (await Ctor.getSupportedFormats?.()) ?? ['qr_code'];
    return formats.includes('qr_code') ? new Ctor({ formats: ['qr_code'] }) : null;
  } catch {
    return null;
  }
}

export async function startCamera(video: HTMLVideoElement, onCode: (value: string) => void): Promise<Camera> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('unavailable' satisfies CameraError);
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  } catch (e) {
    const name = (e as { name?: string }).name;
    throw new Error((name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable') satisfies CameraError);
  }
  video.srcObject = stream;
  video.setAttribute('playsinline', 'true');
  await video.play().catch(() => undefined);

  let stopped = false;
  let stopDecoder = () => {};
  const detector = await nativeDetector();
  if (detector) {
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.readyState >= 2) {
          const codes = await detector.detect(video);
          if (codes[0]?.rawValue) onCode(codes[0].rawValue);
        }
      } catch {
        // A frame that cannot be read is skipped.
      }
      if (!stopped) setTimeout(() => void tick(), 200);
    };
    void tick();
  } else {
    const { BrowserQRCodeReader } = await import('@zxing/browser');
    const reader = new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 200 });
    const controls = await reader.decodeFromVideoElement(video, (result) => {
      if (result) onCode(result.getText());
    });
    stopDecoder = () => controls.stop();
  }

  const track = stream.getVideoTracks()[0];
  const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
  return {
    torchAvailable: !!caps.torch,
    setTorch: async (on) => {
      await track?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
    },
    stop: () => {
      stopped = true;
      stopDecoder();
      for (const tr of stream.getTracks()) tr.stop();
      video.srcObject = null;
    },
  };
}
