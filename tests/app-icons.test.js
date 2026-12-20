import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = file => readFileSync(resolve(process.cwd(), file));
const manifest = JSON.parse(read('public/manifest.webmanifest'));
const html = read('index.html').toString();
const worker = read('public/sw.js').toString();

function pngSize(file) {
  const bytes = read('public/' + file);
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return bytes.readUInt32BE(16) + 'x' + bytes.readUInt32BE(20);
}

describe('Ícones oficiais ALENCAR', () => {
  it('preserva a identidade do PWA e publica ícones de instalação em PNG', () => {
    expect(manifest.name).toBe('Finance Hub');
    expect(manifest.start_url).toBe('/FINANCE-HUB/');
    expect(manifest.scope).toBe('/FINANCE-HUB/');
    expect(manifest.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ sizes: '192x192', purpose: 'any' }),
      expect.objectContaining({ sizes: '512x512', purpose: 'any' }),
      expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
    ]));
    for (const icon of manifest.icons) {
      expect(icon.src).toMatch(/^alencar-/);
      expect(icon.type).toBe('image/png');
      expect(pngSize(icon.src)).toBe(icon.sizes);
      expect(worker).toContain(icon.src);
    }
  });

  it('configura favicon e atalho iOS com os tamanhos esperados', () => {
    expect(html).toContain('href="./alencar-favicon.ico"');
    expect(html).toContain('href="./alencar-favicon-32.png"');
    expect(html).toContain('href="./alencar-touch-icon-180.png"');
    expect(pngSize('alencar-favicon-32.png')).toBe('32x32');
    expect(pngSize('alencar-touch-icon-180.png')).toBe('180x180');
    const ico = read('public/alencar-favicon.ico');
    expect(ico.readUInt16LE(2)).toBe(1);
    const entries = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => ico[6 + index * 16]);
    expect(entries.sort((a,b) => a-b)).toEqual([16, 32, 48]);
    expect(worker).toContain('alencar-favicon.ico');
    expect(worker).toContain('alencar-favicon-32.png');
    expect(worker).toContain('alencar-touch-icon-180.png');
    expect(worker).not.toContain("'finance-hub-v5'");
  });
});
