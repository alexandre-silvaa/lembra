// Gera os PNGs dos ícones a partir dos SVGs desenhados à mão. Rode só quando os SVGs mudarem; os PNGs são commitados.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const icon = here('../src/shared/assets/icon.svg');
const maskable = here('../src/shared/assets/icon-maskable.svg');
const out = (name) => here(`../public/icons/${name}`);

const jobs = [
  [icon, 192, 'icon-192.png'],
  [icon, 512, 'icon-512.png'],
  [maskable, 512, 'icon-maskable-512.png'],
  [icon, 180, 'apple-touch-icon.png'],
];
for (const [source, size, name] of jobs) {
  await sharp(source, { density: 384 }).resize(size, size).png().toFile(out(name));
  console.log(`${name} ${size}x${size}`);
}
