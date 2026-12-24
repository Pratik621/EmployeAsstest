/** Download the QR <svg> currently on the page as SVG or PNG. */
export function downloadQr(svgId: string, fileName: string, type: 'svg' | 'png') {
  const svg = document.getElementById(svgId) as SVGSVGElement | null;
  if (!svg) return;
  const xml = new XMLSerializer().serializeToString(svg);
  if (type === 'svg') return save(new Blob([xml], { type: 'image/svg+xml' }), `${fileName}.svg`);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 600, 600);
    ctx.drawImage(img, 0, 0, 600, 600);
    c.toBlob((b) => b && save(b, `${fileName}.png`));
  };
  img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(xml)));
}
function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  URL.revokeObjectURL(a.href);
}

/** Print only the element with class "print-area" (e.g. one QR sticker) instead of the whole page. */
export function printArea() {
  document.body.classList.add('printing-one');
  window.print();
  setTimeout(() => document.body.classList.remove('printing-one'), 500);
}
