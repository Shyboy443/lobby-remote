import { test } from 'node:test';
import assert from 'node:assert/strict';
import jsQRModule from 'jsqr';
import { qrMatrix, setupPage, terminalQr } from '../src/qr.ts';
import { phoneRelayAddresses } from '../src/relay-link.ts';

// jsqr is CommonJS with an `export default` in its typings; at runtime the import is the function itself
const jsQR = jsQRModule as unknown as typeof jsQRModule.default;

/** Paints a module grid (true = dark) into RGBA pixels with a white quiet zone and decodes it. */
function decode(dark: (r: number, c: number) => boolean, size: number): string | undefined {
  const scale = 8, q = 4;
  const w = (size + q * 2) * scale;
  const px = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!dark(r, c)) continue;
      for (let y = 0; y < scale; y++) {
        for (let x = 0; x < scale; x++) {
          const i = (((r + q) * scale + y) * w + (c + q) * scale + x) * 4;
          px[i] = px[i + 1] = px[i + 2] = 0;
        }
      }
    }
  }
  return jsQR(px, w, w)?.data;
}

const LINK = 'http://192.168.1.6:8787/';

test('the QR matrix scans back to the link', () => {
  const m = qrMatrix(LINK);
  assert.equal(decode((r, c) => m[r][c], m.length), LINK);
});

test('the console QR scans back to the link', () => {
  const lines = terminalQr(LINK).split('\n');
  const width = [...lines[0]].length;
  // undo the half blocks: each character is two module rows; drawn (light) = not dark
  const rows: boolean[][] = [];
  for (const line of lines) {
    const chars = [...line];
    assert.equal(chars.length, width);
    rows.push(chars.map((ch) => !(ch === '█' || ch === '▀')));
    rows.push(chars.map((ch) => !(ch === '█' || ch === '▄')));
  }
  // on a dark console the drawn blocks are the white paper and the blanks are the black modules
  assert.equal(decode((r, c) => rows[r]?.[c] ?? false, width), LINK);
});

test('the setup page carries the QR and the link, escaped', () => {
  const html = setupPage('http://10.0.0.2:8787/?a=<b>');
  assert.match(html, /<svg[^>]+viewBox/);
  assert.match(html, /http:\/\/10\.0\.0\.2:8787\/\?a=&#60;b&#62;/);
  assert.doesNotMatch(html, /<b>"?<\/code>/);
});

test('the phone link prefers the home network over virtual adapters', () => {
  const v4 = (address: string) => [{ address, family: 'IPv4', internal: false }];
  const got = phoneRelayAddresses('ws://localhost:8787/ws', {
    'vEthernet (WSL)': v4('172.20.16.1'),
    'VirtualBox Host-Only Network': v4('192.168.56.1'),
    'Wi-Fi': v4('192.168.1.6'),
    Ethernet: v4('10.0.0.5'),
  });
  assert.deepEqual(got, [
    'ws://192.168.1.6:8787/ws',
    'ws://10.0.0.5:8787/ws',
    'ws://192.168.56.1:8787/ws',
    'ws://172.20.16.1:8787/ws',
  ]);
});
