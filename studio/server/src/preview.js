import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const run = promisify(execFile);
const dist = root => path.join(root, 'frontend', 'dist-studio');
const current = root => path.join(dist(root), 'current');

function slot(root) {
  return fs.existsSync(current(root)) && fs.readFileSync(current(root), 'utf8') === 'b' ? 'b' : 'a';
}

export function activatePreview(root, next) {
  if (!['a','b'].includes(next) || !fs.existsSync(path.join(dist(root),next,'index.html')))
    throw Error('Missing validated preview');
  fs.writeFileSync(current(root) + '.tmp', next);
  fs.renameSync(current(root) + '.tmp', current(root));
}

// Build into the inactive slot. A failed/cancelled turn never replaces a working preview.
export async function buildPreview(root, { signal, before = false } = {}) {
  const next = before ? 'before' : slot(root) === 'a' ? 'b' : 'a';
  const cwd = path.join(root, 'frontend');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(path|pathext|systemroot|windir|comspec|appdata|localappdata|home|userprofile|tmp|temp|tmpdir|lang)$/i.test(key)));
  await run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'studio',
    ...(before ? ['--base','/__before/'] : []), '--outDir', 'dist-studio/' + next], {
    cwd, signal, windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024,
    env: { ...env, NODE_ENV: 'production', VITE_STUDIO_BRIDGE: 'true', VITE_API_BASE_URL: '/api' }
  });
  if (before) {
    const index = path.join(dist(root),next,'index.html');
    fs.writeFileSync(index,fs.readFileSync(index,'utf8').replace('<head>', '<head><base href="/__before/">'));
    return;
  }
  const activate = () => activatePreview(root, next);
  activate.slot = next;
  return activate;
}

function builtSite(directory, routes) {
  const router = express.Router();
  router.use(express.static(directory, { cacheControl: false, index: false, redirect: false }));
  router.get(routes, (_req, res) =>
    res.sendFile('index.html', { root: directory, cacheControl: false }));
  return router;
}

export function serveStudio(root, bundle = 'dist') {
  return builtSite(path.join(root, 'studio', 'web', bundle), '/');
}

export function createPreview(root, pinned) {
  const router = express.Router();
  const routes = /^(?:\/|\/(?:about|concerts|projects(?:\/[\w-]+)?|media|news|shop|contact|privacy)\/?)$/;
  const sites = { a: builtSite(path.join(dist(root), 'a'), routes), b: builtSite(path.join(dist(root), 'b'), routes) };
  router.use('/__before', builtSite(path.join(dist(root),'before'), routes));
  let data;
  router.use('/api/studio', (_req, res) => res.sendStatus(404));
  router.use(async (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
      const source = pathToFileURL(path.join(root, 'frontend', 'dev-data', 'plugin.js'));
      data ??= (await import(source.href)).createPreviewData();
      return data(req, res, next);
    }
    sites[pinned || slot(root)](req, res, next);
  });
  return router;
}
