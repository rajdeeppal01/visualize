// Node strips the types in lib/feed/*.ts happily, but Next writes its imports
// extensionless and ESM will not resolve that. This loader closes the gap for
// the offline replay only; the app never loads it.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const roots = [pathToFileURL(process.cwd() + '/lib/').href, pathToFileURL(process.cwd() + '/scripts/').href];

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('.') && context.parentURL && roots.some((root) => context.parentURL.startsWith(root))) {
    const target = new URL(specifier, context.parentURL).href;
    for (const suffix of ['.ts', '/index.ts', '.tsx', '/index.tsx']) {
      const file = target + suffix;
      if (file.startsWith('file:///') && fs.existsSync(fileURLToPath(file))) {
        return next(file, context);
      }
    }
    // Windows paths inside a file URL carry a leading slash before the drive.
    const asPath = fileURLToPath(target);
    for (const suffix of ['.ts', '.tsx']) {
      const file = asPath + suffix;
      if (fs.existsSync(file)) return next(pathToFileURL(file).href, context);
    }
  }
  return next(specifier, context);
}
