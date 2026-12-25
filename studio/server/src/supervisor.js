import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { loadAuth } from './access.js';
import { hookArgs } from './codex/hooks.js';
import { Workspace } from './git/workspace.js';
import { buildPreview } from './preview.js';

const studio = fileURLToPath(new URL('../../', import.meta.url));
const root = path.resolve(studio, '..');
const runtime = path.join(studio, 'run');
const server = path.join(studio, 'server');
const token = path.join(runtime, 'tunnel.token');
const log = msg => console.log(new Date().toISOString(), msg);

function config() {
  const env = parseEnv(fs.readFileSync(path.join(studio, '.env.access'), 'utf8'));
  loadAuth({...env,NODE_ENV:'production'});
  if (!['cloudflare','admin'].includes(env.STUDIO_AUTH_MODE) || env.STUDIO_AI_PROVIDER !== 'codex' ||
      env.STUDIO_GIT_PUSH_ENABLED !== 'false') throw new Error('Check .env.access deployment settings.');
  for (const name of ['STUDIO_TUNNEL_ENABLED', 'STUDIO_SERVER_AI_ENABLED']) {
    if (!['true', 'false'].includes(env[name])) throw new Error('Expected true or false for ' + name);
  }
  return env;
}

function checkFile(file, name) {
  if (!file || !path.isAbsolute(file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new Error('Missing ' + name);
  }
}

function prepare(env) {
  if (env.STUDIO_AUTH_MODE === 'admin') {
    if (!['true','false'].includes(env.STUDIO_SSH_ENABLED)) throw Error('Check STUDIO_SSH_ENABLED');
    if (env.STUDIO_SSH_ENABLED === 'true') {
      checkFile(env.STUDIO_SSH_BIN,'STUDIO_SSH_BIN');
      checkFile(path.join(runtime,'tunnel_key'),'run/tunnel_key');
      checkFile(path.join(runtime,'known_hosts'),'run/known_hosts');
    }
  } else checkFile(env.STUDIO_NGINX_BIN, 'STUDIO_NGINX_BIN');
  if (env.STUDIO_TUNNEL_ENABLED === 'true') {
    checkFile(env.STUDIO_CLOUDFLARED_BIN, 'STUDIO_CLOUDFLARED_BIN');
    checkFile(token, 'run/tunnel.token');
    if (!fs.readFileSync(token, 'utf8').trim()) throw new Error('Empty tunnel token file');
  }
  if (env.STUDIO_SERVER_AI_ENABLED === 'true') {
    checkFile(env.STUDIO_CODEX_BIN, 'STUDIO_CODEX_BIN');
    if (!path.isAbsolute(env.CODEX_HOME || '')) throw Error('Set an absolute CODEX_HOME for the Studio account.');
    hookArgs(env);
    new Workspace(root).head();
    if (env.STUDIO_PR_ENABLED === 'true') {
      const gh=spawnSync('gh',['auth','status','--active','--hostname','github.com'],{windowsHide:true,timeout:15000});
      if (gh.status!==0) throw Error('Check GitHub CLI and the Studio account.');
    }
    const login = spawnSync(env.STUDIO_CODEX_BIN, ['login', 'status'], {
      windowsHide:true, timeout:15000, env:{...process.env,CODEX_HOME:env.CODEX_HOME}
    });
    if (login.status !== 0 || !/using ChatGPT/i.test(login.stdout + ' ' + login.stderr)) {
      throw new Error('Check the authorized server account with codex login status.');
    }
  }
  fs.mkdirSync(path.join(runtime, 'logs'), { recursive: true });
  if (env.STUDIO_AUTH_MODE === 'admin') return null;
  const nginxArgs = ['-p', './', '-c', path.join(studio, 'nginx/windows.conf').replaceAll('\\', '/')];
  const check = spawnSync(env.STUDIO_NGINX_BIN, [...nginxArgs, '-t'], { cwd: runtime, windowsHide: true, stdio: 'inherit' });
  if (check.status !== 0) throw new Error('Nginx config test failed');
  return nginxArgs;
}

const children = new Map();
let stopping = false;

export function supervise(name, bin, args, cwd, env) {
  if (stopping) return;
  const child = spawn(bin, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] });
  children.set(name, child);
  log(name + ' started pid=' + child.pid);
  child.on('error', err => log(name + ' failed: ' + err.code));
  child.once('close', code => {
    children.delete(name);
    if (stopping) return;
    if (name==='api' && env.STUDIO_SSH_ENABLED==='true') {
      // Do not leave an SSH forward alive if another process could claim the API port.
      stopAll();
      process.exitCode=1;
      return;
    }
    log(name + ' exited (' + code + '), restarting in 5s');
    setTimeout(() => supervise(name, bin, args, cwd, env), 5000);
  });
}

export function stopAll() {
  stopping = true;
  for (const child of children.values()) child.kill();
}

async function status(mode) {
  const opts = () => ({ signal: AbortSignal.timeout(3000) });
  const api = await fetch('http://127.0.0.1:4170/health', opts());
  const data = await api.json();
  if (data.service !== 'twiiiins-studio' || data.authMode !== mode) throw new Error('Access API not ready');
  const gateway = await fetch('http://127.0.0.1:'+(mode==='admin'?4170:4180)+'/api/studio/auth/me', opts());
  if (gateway.status !== 403 || (await gateway.json()).error !== 'HOST_DENIED') throw new Error('Unexpected gateway response');
  log('Access API and gateway healthy. Direct requests blocked.');
}

async function main(action) {
  if (action === 'status') return status(config().STUDIO_AUTH_MODE);
  if (action === 'build' || action === 'build-admin') {
    const bundle = action === 'build-admin' ? ['admin','--outDir','dist-admin'] : ['access'];
    const web = path.join(studio, 'web');
    const build = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', ...bundle],
      { cwd: web, windowsHide: true, stdio: 'inherit' });
    if (build.status !== 0) throw new Error('Studio build failed');
    (await buildPreview(root))();
    return log('Studio and preview built');
  }
  const env = config();
  const nginxArgs = prepare(env);
  const admin = env.STUDIO_AUTH_MODE === 'admin';
  checkFile(path.join(studio, admin ? 'web/dist-admin/index.html' : 'web/dist/index.html'), 'Studio build');
  const preview = path.join(root, 'frontend/dist-studio');
  const slot = fs.readFileSync(path.join(preview, 'current'), 'utf8');
  if (!['a', 'b'].includes(slot)) throw new Error('Bad preview slot');
  checkFile(path.join(preview, slot, 'index.html'), 'preview build');
  if (action === 'check') return log('Configuration ready');
  if (action !== 'run') throw new Error('Expected check, build, status or run');
  for (const port of admin ? [4170] : [4170,4180]) {
    await new Promise((resolve, reject) => {
      const probe = createServer();
      probe.once('error', reject);
      probe.listen(port, '127.0.0.1', () => probe.close(resolve));
    });
  }
  process.once('SIGINT', stopAll);
  process.once('SIGTERM', stopAll);
  process.on('exit', stopAll);
  // Do not pass the parent shell's Studio credentials to other processes.
  const common = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(STUDIO_|CF_|CLOUDFLARE|TUNNEL_|OPENAI_|TELEGRAM_|ANTHROPIC_|NODE_OPTIONS)/i.test(key)));
  supervise('api', process.execPath, ['src/index.js'], server, {
    ...common, ...env, NODE_ENV: 'production', STUDIO_PORT: '4170', STUDIO_CONTAINER: 'false',
    STUDIO_REPO_DIR: root, STUDIO_DATA_DIR: path.join(server, 'data/access')
  });
  if (!admin) supervise('gateway', env.STUDIO_NGINX_BIN, nginxArgs, runtime, common);
  if (admin ? env.STUDIO_SSH_ENABLED === 'true' : env.STUDIO_TUNNEL_ENABLED === 'true') {
    // Never connect a tunnel to a development server or an occupied gateway port.
    for (let attempt = 0; ; attempt++) {
      if (stopping) return;
      try { await status(env.STUDIO_AUTH_MODE); break; } catch (err) {
        if (attempt >= 20) throw err;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
    if (admin) {
      supervise('ssh',env.STUDIO_SSH_BIN,[
        '-F','none','-NT','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes',
        '-o','UserKnownHostsFile=known_hosts','-o','GlobalKnownHostsFile=none','-o','UpdateHostKeys=no',
        '-o','ExitOnForwardFailure=yes','-o','ServerAliveInterval=20','-o','ServerAliveCountMax=3',
        '-o','ConnectTimeout=15','-i','tunnel_key','-R','/srv/twiiiins-studio/socket/api.sock:127.0.0.1:4170',
        'studio-tunnel@twiiiins.com'
      ],runtime,common);
      return;
    }
    supervise('tunnel', env.STUDIO_CLOUDFLARED_BIN, ['tunnel', '--no-autoupdate', 'run', '--token-file', token], runtime, common);
  }
}

if (import.meta.main) {
  main(process.argv[2]).catch(err => {
    console.error(err.message);
    stopAll();
    process.exitCode = 1;
  });
}
