// QR codes for the phone link: one drawn in the console, one on a setup page opened on the PC.

import qrcode from 'qrcode-generator';

/** The QR modules for `text` (true = dark), without a quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

/**
 * The QR code as console text, two module rows per line with half blocks.
 * Consoles are dark, so the light parts are drawn and the dark modules are left blank.
 */
export function terminalQr(text: string, quiet = 2): string {
  const m = qrMatrix(text);
  const size = m.length + quiet * 2;
  const light = (r: number, c: number) => {
    const rr = r - quiet, cc = c - quiet;
    if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) return true;
    return !m[rr][cc];
  };
  const lines: string[] = [];
  for (let r = 0; r < size; r += 2) {
    let line = '';
    for (let c = 0; c < size; c++) {
      const top = light(r, c);
      const bottom = r + 1 < size ? light(r + 1, c) : false;
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** A page for the PC screen: a big QR code for the phone camera and the steps around it. */
export function setupPage(link: string): string {
  const m = qrMatrix(link);
  const q = 4;
  const n = m.length + q * 2;
  let path = '';
  m.forEach((row, r) => row.forEach((dark, c) => { if (dark) path += `M${c + q} ${r + q}h1v1h-1z`; }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Lobby Remote - connect your phone</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
         background: #0b1426; color: #e8eef7; font: 18px/1.5 "Segoe UI", system-ui, sans-serif; }
  main { display: flex; gap: 48px; align-items: center; padding: 40px; max-width: 980px; flex-wrap: wrap; justify-content: center; }
  .qr { width: 340px; height: 340px; padding: 0; border-radius: 18px; overflow: hidden; box-shadow: 0 0 60px rgba(46,230,182,.35); }
  .qr svg { width: 100%; height: 100%; display: block; }
  h1 { margin: 0 0 6px; font-size: 34px; color: #2ee6b6; }
  ol { padding-left: 24px; margin: 18px 0; } li { margin: 10px 0; }
  code { background: #16233d; padding: 3px 8px; border-radius: 6px; font-size: 17px; color: #fff; }
  .sub { color: #9fb0c8; } b { color: #fff; }
</style></head>
<body><main>
  <div class="qr">${svg}</div>
  <div>
    <h1>Connect your phone</h1>
    <div class="sub">Lobby Remote is running on this PC.</div>
    <ol>
      <li>Put your phone on the <b>same Wi-Fi</b> as this PC (not mobile data).</li>
      <li>Open the phone <b>camera</b> and point it at the QR code, then tap the link that pops up.<br>
          <span class="sub">No QR? Type this in the phone browser:</span> <code>${esc(link)}</code></li>
      <li><b>iPhone:</b> in Safari tap <b>Share</b> &rarr; <b>Add to Home Screen</b>.<br>
          <b>Android:</b> in Chrome tap <b>&#8942;</b> &rarr; <b>Add to Home screen</b>.</li>
      <li>Open <b>Lobby Remote</b> from your home screen and type the password you chose.</li>
    </ol>
    <div class="sub">You can close this page. Keep the black Lobby Remote window open while you play.</div>
  </div>
</main></body></html>
`;
}
