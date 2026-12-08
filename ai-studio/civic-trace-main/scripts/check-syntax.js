import fs from 'fs';
import path from 'path';
import { transform } from 'esbuild';

const rootDir = process.cwd();
const targets = ['server.js', 'vite.config.js', 'src'];
const disallowedExtensions = ['.ts', '.tsx'];
const jsFiles = [];

function walk(entryPath) {
  const fullPath = path.resolve(rootDir, entryPath);
  if (!fs.existsSync(fullPath)) return;
  const stat = fs.statSync(fullPath);
  if (stat.isDirectory()) {
    for (const item of fs.readdirSync(fullPath)) {
      if (item === 'node_modules' || item === 'dist') continue;
      walk(path.join(entryPath, item));
    }
  } else {
    const ext = path.extname(fullPath);
    if (disallowedExtensions.includes(ext)) {
      throw new Error(`Disallowed TypeScript file found: ${entryPath}`);
    }
    if (ext === '.js' || ext === '.jsx') {
      jsFiles.push({ rel: entryPath, abs: fullPath, loader: ext === '.jsx' ? 'jsx' : 'js' });
    }
  }
}

async function run() {
  for (const target of targets) {
    walk(target);
  }

  for (const file of jsFiles) {
    const code = fs.readFileSync(file.abs, 'utf8');
    await transform(code, {
      loader: file.loader,
      jsx: 'automatic',
      sourcefile: file.rel,
    });
  }

  console.log(`Syntax and JSX check passed for ${jsFiles.length} JavaScript/JSX files (0 TypeScript files).`);
}

run().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
