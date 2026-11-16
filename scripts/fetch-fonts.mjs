// Downloads Latin-subset variable fonts so the prototype renders identically offline.
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'fonts');
await mkdir(OUT, { recursive: true });

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

async function grab(cssUrl, file, style = 'normal') {
  const css = await (await fetch(cssUrl, { headers: { 'user-agent': UA } })).text();
  const blocks = css.split('@font-face').slice(1);
  const candidates = blocks.filter((b) => b.includes('U+0000-00FF'));
  const styled = candidates.filter((b) => (b.match(/font-style:\s*([^;]+);/)?.[1]?.trim() ?? 'normal') === style);
  const latin = styled[0] ?? candidates[0] ?? blocks[blocks.length - 1];
  const url = latin.match(/url\((https:[^)]+\.woff2)\)/)?.[1];
  const weight = latin.match(/font-weight:\s*([^;]+);/)?.[1]?.trim();
  if (!url) throw new Error('no woff2 in ' + file);
  const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
  await writeFile(path.join(OUT, file), buf);
  console.log(file, buf.length, 'bytes', 'weight', weight);
}

await grab('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..700;1,9..144,300..700&display=swap', 'fraunces.woff2');
await grab('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..700;1,9..144,300..700&display=swap', 'fraunces-italic.woff2', 'italic');
await grab('https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap', 'inter.woff2');
