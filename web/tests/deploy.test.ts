/** The live site must be locked down exactly like the one tested here. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HEADERS } from '../scripts/serve';

const file = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const template = file('../../infra/site.yaml');
const amplify = file('../../infra/deploy-site.sh').replace(/\r/g, '').replace(/\\"/g, '"');

describe('the AWS website', () => {
  it.each(Object.entries(HEADERS))('on Amplify sends %s as the local server does', (name, value) => {
    const quoted = name === 'Content-Security-Policy' ? `"${value}"` : value;
    expect(amplify).toContain(`- key: ${name}\n        value: ${quoted}\n`);
  });

  it.each(Object.entries(HEADERS))('sends %s as the local server does', (name, value) => {
    if (name === 'Content-Security-Policy') expect(template).toContain(`ContentSecurityPolicy: "${value}"`);
    else if (name === 'Referrer-Policy') expect(template).toContain(`ReferrerPolicy: ${value}`);
    else expect(template).toContain(`Header: ${name}, Value: ${value}`);
  });

  it('can be installed: the manifest names icons that exist', () => {
    const manifest = JSON.parse(file('../public/manifest.webmanifest')) as { display: string; icons: { src: string; sizes: string }[] };
    expect(manifest.display).toBe('standalone');
    for (const icon of manifest.icons) {
      const png = readFileSync(new URL(`../public${icon.src}`, import.meta.url));
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
    }
  });
});
