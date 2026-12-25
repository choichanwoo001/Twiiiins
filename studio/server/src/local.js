import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { Workspace } from './git/workspace.js';
import { StudioStore } from './store.js';
import { StudioWorker } from './worker.js';
import { createStudioApp } from './index.js';
import { buildPreview,createPreview } from './preview.js';

const source = fileURLToPath(new URL('../../../',import.meta.url));
const local = path.join(source,'.local/studio-demo');
export function initDemo(directory=local) {
  const root = path.join(directory,'site');
  if (!fs.existsSync(root)) {
    const frontend = path.join(root,'frontend');
    fs.mkdirSync(frontend,{recursive:true});
    // A one-time snapshot of public app sources. Never copy .env files, history or runtime data.
    for (const name of ['src','public','dev-data','studio-bridge','tests/unit','package.json','index.html','vite.config.js','vitest.config.js'])
      fs.cpSync(path.join(source,'frontend',name),path.join(frontend,name),{recursive:true});
    fs.writeFileSync(path.join(root,'.gitignore'),'frontend/node_modules\nfrontend/dist-studio/\nfrontend/dist/\n');
    const repo = new Workspace(root);
    repo.git('init','-b','main');
    repo.git('add','.gitignore','frontend');
    repo.git('commit','-m','chore: 로컬 Studio 체험용 화면 준비');
    repo.git('branch','develop');
    repo.git('switch','-c','aistudio');
    fs.symlinkSync(path.join(source,'frontend/node_modules'),path.join(frontend,'node_modules'),process.platform==='win32'?'junction':'dir');
  }
  return {root,store:new StudioStore(path.join(directory,'data'))};
}

if (import.meta.main) {
  if (process.env.NODE_ENV==='production') throw Error('Local preview only.');
  const {root,store} = initDemo();
  const web = path.join(source,'studio/web');
  const port = Number(process.env.STUDIO_LOCAL_PORT || 5185);
  const previewUrl = 'http://127.0.0.1:'+(port+1);
  execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir','dist-local'],{cwd:web,windowsHide:true});
  if (!store.getLockStatus().job?.pending) (await buildPreview(root))();
  const preview = express();
  preview.use((req,res,next)=>{
    if (req.get('host')!=='127.0.0.1:'+(port+1) || !['GET','HEAD'].includes(req.method)) return res.sendStatus(403);
    res.set('Content-Security-Policy',"frame-ancestors http://127.0.0.1:"+port+"; object-src 'none'; form-action 'none'; connect-src 'self'");
    next();
  });
  preview.use(createPreview(root));
  const app = createStudioApp({store,provider:'codex',previewUrl,worker:new StudioWorker({repoRoot:root})});
  app.use(express.static(path.join(web,'dist-local'),{cacheControl:false}));
  preview.listen(port+1,'127.0.0.1');
  app.listen(port,'127.0.0.1',()=>console.log('Local Studio http://127.0.0.1:'+port));
}
