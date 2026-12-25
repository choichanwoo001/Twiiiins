import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import express from 'express';
import { buildPreview, createPreview } from '../preview.js';
import { StudioAIError } from '../codex.js';

async function verifyBrowser(root, slot, job, signal) {
  const {chromium} = await import(pathToFileURL(path.join(root,'frontend/node_modules/playwright/index.mjs')));
  const app = express();
  app.use(createPreview(root,slot));
  const server = app.listen(0,'127.0.0.1');
  let browser;
  const stop = () => browser?.close().catch(()=>{});
  try {
    await once(server,'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({headless:true});
    signal.addEventListener('abort',stop,{once:true});
    for (const [width,lang] of [[1366,'en'],[390,'de'],[768,'en']]) {
      signal.throwIfAborted();
      const context = await browser.newContext({viewport:{width,height:860},serviceWorkers:'block'});
      const errors = [];
      await context.route('**/*',route=>{
        const request = route.request();
        if (new URL(request.url()).origin!==origin || request.method()!=='GET') return route.abort();
        return route.continue();
      });
      await context.routeWebSocket('**/*',ws=>ws.close());
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on('pageerror',error=>errors.push(error));
      await page.addInitScript(language=>{
        localStorage.setItem('twiiiins-website-language',language);
        localStorage.setItem('twiiiins-cookie-preferences',JSON.stringify({version:1,media:false,savedAt:Date.now()}));
      },lang);
      await page.goto(origin+job.targetPage,{waitUntil:'domcontentloaded',timeout:15000});
      await page.waitForSelector('#app [data-studio-source]');
      if (new URL(page.url()).pathname!==job.targetPage) throw Error('unexpected page');
      if (await page.evaluate(l=>document.documentElement.lang!==l || document.documentElement.scrollWidth>innerWidth+1,lang))
        throw Error('language or overflow');
      if (width===1366) {
        for (const {action,selector,value} of job.plan.checks) {
          const el = page.locator('css='+selector).first();
          if (action==='click') await el.click();
          if (action==='fill') await el.fill(value);
          if (action==='text') await page.locator('css='+selector).filter({hasText:value}).first().waitFor();
          if (action==='visible' || action==='absent') await el.waitFor({state:action==='visible'?'visible':'hidden'});
        }
      }
      if (errors.length || new URL(page.url()).origin!==origin) throw Error('runtime');
      await context.close();
    }
  } finally {
    signal.removeEventListener('abort',stop);
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}

export async function verify(root, job, signal, progress) {
  const checks = [];
  let stage;
  try {
    progress(stage='미리보기 빌드');
    const activate = await buildPreview(root,{signal});
    checks.push(stage);
    if (job.routing.type!=='simple') {
      progress(stage='관련 단위 테스트');
      const tests = ['preferences','services'];
      if (job.routing.view==='ProjectDetail') tests.push('project-detail');
      const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>
        /^(path|pathext|systemroot|windir|comspec|appdata|localappdata|home|userprofile|tmp|temp|tmpdir|lang)$/i.test(k)));
      await promisify(execFile)(process.execPath, ['node_modules/vitest/vitest.mjs','run',...tests.map(x=>'tests/unit/'+x+'.test.js')],{
        cwd:path.join(root,'frontend'), windowsHide:true, timeout:120000, env, signal
      });
      checks.push(stage);
    }
    progress(stage='영어·독일어 및 PC·태블릿·모바일 화면 검사');
    await verifyBrowser(root,activate.slot,job,signal);
    checks.push(stage);
    if (job.plan.checks.length) checks.push('계획에 포함된 브라우저 검사 ' + job.plan.checks.length + '건');
    return {activate, checks};
  } catch (err) {
    if (process.env.STUDIO_TEST_DEBUG==='1') console.warn(err.message.slice(-600));
    throw new StudioAIError(422,stage + ' 단계에서 실패했습니다.');
  }
}
