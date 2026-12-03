/** Browser canvas limits (Chromium/WebView2): longest side and total pixels. */
export const MAX_CANVAS_SIDE = 16_384;
export const MAX_CANVAS_AREA = 268_435_456;

/** 1 when the image fits a canvas at full size, else the factor that makes it fit. */
export function exportScale(w: number, h: number): number {
  return Math.min(1, MAX_CANVAS_SIDE / Math.max(w, h), Math.sqrt(MAX_CANVAS_AREA / (w * h)));
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The image could not be loaded for export'));
    img.src = src;
  });
}

/** Draws the original image at full size (or scaled to fit the canvas limits) plus the drawing; PNG bytes. */
export async function renderAnnotatedPng(src: string, svg: string, w: number, h: number): Promise<Uint8Array> {
  const scale = exportScale(w, h);
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const [photo, drawing] = await Promise.all([
    loadImage(src),
    loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Drawing is not available here');
  g.drawImage(photo, 0, 0, cw, ch);
  g.drawImage(drawing, 0, 0, cw, ch);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The PNG could not be created');
  return new Uint8Array(await blob.arrayBuffer());
}

/** `<card name> - <caption or position>.png`, safe as a Windows file name. */
export function exportFileName(cardName: string, caption: string, position: number): string {
  const raw = `${cardName} - ${caption.trim() || String(position)}`;
  const safe = [...raw].map((ch) => (ch.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(ch) ? '-' : ch)).join('');
  return `${safe.replace(/[. ]+$/, '').slice(0, 180)}.png`;
}
