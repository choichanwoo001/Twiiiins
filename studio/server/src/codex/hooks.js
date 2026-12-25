import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Optional defense in depth for a dedicated, separately authenticated CLI home.
// The server never marks a hook trusted or imports existing user hooks.
export function nativeHooks() {
  const command = [process.execPath,fileURLToPath(new URL('./reject-tool.js',import.meta.url))]
    .map(file=>'"'+file.replaceAll('\\','/')+'"').join(' ');
  return {hooks:{PreToolUse:[{hooks:[{type:'command',command,timeout:5}]}]}};
}

export function hookArgs(env) {
  if (env.STUDIO_CODEX_NATIVE_HOOKS!=='true') return ['--disable','hooks'];
  if (!env.CODEX_HOME || !path.isAbsolute(env.CODEX_HOME)) throw Error('A dedicated CODEX_HOME is required.');
  const file = path.join(env.CODEX_HOME,'hooks.json');
  if (JSON.stringify(JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')))!==JSON.stringify(nativeHooks()))
    throw Error('Expected the reviewed Studio hook configuration.');
  return ['--enable','hooks'];
}

if (import.meta.main) console.log(JSON.stringify(nativeHooks(),null,2));
