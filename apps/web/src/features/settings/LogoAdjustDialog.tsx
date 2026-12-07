import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, clampCrop, cropDrawRect, Dialog, fitCrop, initialCrop, zoomCrop, zoomLimits, type CropState } from '@lp/ui';

const FRAME = 256; // on-screen frame, px
const OUT = 512; // saved logo, px
const MAX_BYTES = 512 * 1024; // server limit
const STEPS = 200; // zoom slider resolution

type Background = 'white' | 'black' | 'card';

interface Loaded {
  img: HTMLImageElement;
  url: string;
  w: number;
  h: number;
}

const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((r) => c.toBlob(r, type, q));
const toBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(b);
  });

/** Draws the frame at OUT×OUT; WebP where the browser can encode it, else JPEG; lowers quality until ≤ 512 KB. */
async function exportLogo(l: Loaded, s: CropState, fill: string): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = OUT;
  canvas.height = OUT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, OUT, OUT);
  ctx.imageSmoothingQuality = 'high';
  const r = cropDrawRect(l.w, l.h, FRAME, s, OUT);
  ctx.drawImage(l.img, r.x, r.y, r.width, r.height);
  for (const q of [0.92, 0.8, 0.65]) {
    let blob = await toBlob(canvas, 'image/webp', q);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', q);
    if (blob && blob.size <= MAX_BYTES) return toBase64(blob);
  }
  return null;
}

/**
 * Adjust step between picking a logo file and uploading it: zoom, drag (or arrow keys), fit the whole
 * logo, and a background colour. Saves a 512×512 image through `onSave` (base64, no data: prefix).
 */
export function LogoAdjustDialog({
  file,
  cardColor,
  saving,
  error,
  onSave,
  onCancel,
  onUnreadable,
}: {
  file: File;
  cardColor: string;
  saving: boolean;
  error: string | null;
  onSave: (dataBase64: string) => void;
  onCancel: () => void;
  onUnreadable: () => void;
}) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [crop, setCrop] = useState<CropState>({ scale: 1, dx: 0, dy: 0 });
  const [bg, setBg] = useState<Background>('white');
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; dx: number; dy: number } | null>(null);
  const unreadable = useRef(onUnreadable);
  unreadable.current = onUnreadable;

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    let live = true;
    img.onload = () => {
      if (!live) return;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) return unreadable.current();
      setLoaded({ img, url, w, h });
      setCrop(initialCrop(w, h, FRAME));
    };
    img.onerror = () => live && unreadable.current();
    img.src = url;
    return () => {
      live = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const fill = bg === 'white' ? '#FFFFFF' : bg === 'black' ? '#000000' : cardColor;
  const set = (s: CropState) => loaded && setCrop(clampCrop(loaded.w, loaded.h, FRAME, s));

  // Zoom slider on a log scale, so each step feels the same whether zoomed in or out.
  const limits = loaded ? zoomLimits(loaded.w, loaded.h, FRAME) : { min: 1, max: 1 };
  const span = Math.log(limits.max / limits.min) || 1;
  const sliderValue = Math.round((Math.log(crop.scale / limits.min) / span) * STEPS);
  const onSlider = (v: number) => loaded && setCrop(zoomCrop(loaded.w, loaded.h, FRAME, crop, limits.min * Math.exp((v / STEPS) * span)));

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: crop.dx, dy: crop.dy };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    set({ scale: crop.scale, dx: d.dx + e.clientX - d.x, dy: d.dy + e.clientY - d.y });
  };
  const endDrag = () => {
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 16 : 4;
    const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = move[e.key];
    if (!m) return;
    e.preventDefault();
    set({ scale: crop.scale, dx: crop.dx + m[0], dy: crop.dy + m[1] });
  };

  const save = async () => {
    if (!loaded) return;
    setExportError(null);
    setExporting(true);
    try {
      const b64 = await exportLogo(loaded, crop, fill);
      if (b64) onSave(b64);
      else setExportError(t('settings.logoSaveFailed'));
    } finally {
      setExporting(false);
    }
  };

  const shown = loaded ? { w: loaded.w * crop.scale, h: loaded.h * crop.scale } : null;
  const swatches: { id: Background; label: string; color: string }[] = [
    { id: 'white', label: t('settings.logoBgWhite'), color: '#FFFFFF' },
    { id: 'black', label: t('settings.logoBgBlack'), color: '#000000' },
    { id: 'card', label: t('settings.logoBgCard'), color: cardColor },
  ];

  return (
    <Dialog title={t('settings.logoAdjustTitle')} onClose={onCancel}>
      <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('settings.logoAdjustHelp')}</p>
      <div
        role="img"
        aria-label={t('settings.logoFrame')}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
        className="relative mx-auto shrink-0 cursor-grab touch-none select-none overflow-hidden rounded-xl border border-charcoal/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 active:cursor-grabbing dark:border-white/15"
        style={{ width: FRAME, height: FRAME, backgroundColor: fill }}
      >
        {loaded && shown ? (
          <img
            src={loaded.url}
            alt=""
            draggable={false}
            className="pointer-events-none absolute max-w-none"
            style={{ width: shown.w, height: shown.h, left: FRAME / 2 + crop.dx - shown.w / 2, top: FRAME / 2 + crop.dy - shown.h / 2 }}
          />
        ) : null}
        {/* What round card styles keep: the circle inscribed in the square. */}
        <div className="pointer-events-none absolute inset-0 rounded-full border border-dashed border-black/40 shadow-[0_0_0_1px_rgb(255_255_255/0.5)]" aria-hidden="true" />
      </div>

      <div className="flex items-center gap-3">
        <label htmlFor="logo-zoom" className="shrink-0 text-sm font-medium">
          {t('settings.logoZoom')}
        </label>
        <input
          id="logo-zoom"
          type="range"
          min={0}
          max={STEPS}
          value={Number.isFinite(sliderValue) ? sliderValue : 0}
          disabled={!loaded}
          onChange={(e) => onSlider(Number(e.target.value))}
          className="min-h-12 flex-1 accent-brand-600"
        />
        <Button variant="secondary" disabled={!loaded} onClick={() => loaded && setCrop(fitCrop(loaded.w, loaded.h, FRAME))}>
          {t('settings.logoFit')}
        </Button>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('settings.logoBackground')}</legend>
        <div className="flex flex-wrap gap-2">
          {swatches.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={bg === s.id}
              onClick={() => setBg(s.id)}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
                bg === s.id ? 'border-brand-600 bg-brand-50 text-brand-700 dark:border-accent-cyan dark:bg-accent-cyan/15 dark:text-accent-cyan' : 'border-charcoal/15 hover:border-charcoal/30 dark:border-white/15'
              }`}
            >
              <span className="size-4 rounded-full border border-charcoal/20" style={{ backgroundColor: s.color }} aria-hidden="true" />
              {s.label}
            </button>
          ))}
        </div>
      </fieldset>

      {exportError || error ? <Alert tone="danger">{exportError ?? error}</Alert> : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button disabled={!loaded || saving || exporting} onClick={() => void save()}>
          {t('settings.logoSave')}
        </Button>
      </div>
    </Dialog>
  );
}
