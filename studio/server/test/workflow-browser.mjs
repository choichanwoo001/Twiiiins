// Run after building the local web bundle. Exercise the full Git, validation and browser pipeline offline.
import {chromium,expect} from '../../../frontend/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {initDemo} from '../src/local.js';
import {createStudioApp} from '../src/index.js';
import {StudioWorker} from '../src/worker.js';
import {createPreview} from '../src/preview.js';
import {buildPreview} from '../src/preview.js';
import {runCodex} from '../src/codex.js';

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'studio-web-'));
const {root,store}=initDemo(path.join(tmp,'.local','studio-demo'));
const live=process.argv.includes('--live');
const codex=live ? runCodex : async (_,options)=>{
  if (options.outputSchema?.endsWith('plan.json')) return JSON.stringify({
    summary:'공연 제목 강조',steps:['제목 글자 간격 조절'],preserve:['기존 공연 데이터'],criteria:['제목 자간 3px'],
    checks:[{action:'visible',selector:'.concert-title h1',value:''}],reviewReason:'',skills:['design']
  });
  if (options.outputSchema?.endsWith('review.json')) return JSON.stringify({approved:true,reason:'',criteria:[true]});
  return JSON.stringify({patches:[{path:'frontend/src/views/Concert.vue',mode:'replace',find:'<style scoped>',replace:'<style scoped>\n.concert-title h1 {letter-spacing:3px !important;}'}],aiRiskFlag:false,replyText:'제목 간격을 변경했습니다.'});
};
const serve=async app=>{
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {server,url:'http://127.0.0.1:'+server.address().port};
};
let browser,ui,preview;
try {
  (await buildPreview(root))();
  preview=await serve(express().use(createPreview(root)));
  const app=createStudioApp({store,worker:new StudioWorker({repoRoot:root}),codex,provider:'codex',previewUrl:preview.url});
  app.use(express.static(fileURLToPath(new URL('../../web/dist-local/',import.meta.url))));
  ui=await serve(app);
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:940}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',r=>[ui.url,preview.url].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  await page.goto(ui.url);
  await page.getByRole('button',{name:'스튜디오 들어가기'}).click();
  await expect(page.locator('.bridge-pill')).toHaveClass(/online/,{timeout:20000});
  const frame=page.frameLocator('iframe[title="Twiiiins 수정 화면"]');
  const h1=frame.locator('.concert-title h1');
  await expect(h1).toBeVisible({timeout:20000});
  const before=await h1.evaluate(el=>getComputedStyle(el).letterSpacing);
  await page.locator('.composer input').fill('공연 페이지 제목 h1에만 CSS로 글자 간격 3px을 적용해줘. 나머지는 유지해줘.');
  await page.getByRole('button',{name:'전송'}).click();
  await page.getByRole('button',{name:'계획 승인하고 수정 시작'}).click({timeout:120000});
  await page.reload();
  await page.getByRole('button',{name:'나란히 비교'}).click({timeout:240000});
  const old=page.frameLocator('iframe[title="작업 시작 전 화면"]').locator('.concert-title h1');
  await expect(old).toHaveCSS('letter-spacing',before,{timeout:15000});
  await expect(h1).toHaveCSS('letter-spacing','3px',{timeout:15000});
  await page.getByRole('button',{name:'태블릿 768'}).click();
  await page.getByRole('button',{name:'모바일 390'}).click();
  await page.getByRole('button',{name:'로컬 수정 승인하고 마치기'}).click();
  await expect(page.getByText('로컬에 저장했습니다.',{exact:false})).toBeVisible({timeout:20000});
  await page.getByRole('button',{name:'작업 이력'}).click();
  await expect(page.locator('dialog')).toContainText('로컬 승인');
  expect(errors).toEqual([]);
  console.log('Browser approval, reload, comparison, mobile and history passed');
} catch(err) {
  console.error(store.listJobs().map(j=>[j.status,j.problem,j.events?.slice(-3)]));
  throw err;
} finally {
  await browser?.close();
  ui?.server.close();
  preview?.server.close();
  fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});
}
