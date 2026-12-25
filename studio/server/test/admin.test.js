import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AdminAuth,createAccount } from '../src/admin.js';

const host='studio.twiiiins.com',preview='preview-studio.twiiiins.com',origin='https://'+host;
const settings={STUDIO_HOST:host,STUDIO_PREVIEW_HOST:preview,STUDIO_TUNNEL_ENABLED:'false',STUDIO_GIT_PUSH_ENABLED:'false'};

test('Admin rejects local credentials, wrong hosts, cross-origin writes and preview cookie replay',async()=>{
  const password=randomUUID();
  await assert.rejects(createAccount('admin','dev-password'));
  const account=await createAccount('owner',password);
  assert.ok(!JSON.stringify(account).includes(password));
  assert.throws(()=>new AdminAuth({...settings,STUDIO_HOST:preview},account));
  assert.throws(()=>new AdminAuth({...settings,STUDIO_TUNNEL_ENABLED:'invalid'},account));
  const auth=new AdminAuth({...settings,STUDIO_TUNNEL_ENABLED:'true'},account);
  assert.equal(await auth.authenticate('dev','dev-password'),null);
  const user=await auth.authenticate('owner',password);
  assert.equal(user.role,'DEVELOPER');
  const token=auth.signSession(user);
  const cookie=auth.cookieHeader(token);
  assert.match(cookie,/^__Host-studio=.*HttpOnly; Secure; SameSite=Strict/);
  function request(server,session,body,source=origin,extra={}) {
    const headers={host:server,cookie:session,origin:source,'x-forwarded-proto':'https',...extra};
    const req={method:body?'POST':'GET',body,path:server===preview?'/__session':'/api/studio/jobs',
      get:name=>headers[name],is:mime=>mime===(server===preview?'text/plain':'application/json')};
    let status=200,issued;
    const res={status(code){status=code;return this;},set(key,value){if(key==='Set-Cookie')issued=value;},
      json(){},sendStatus(code){status=code;}};
    auth.middleware()(req,res,()=>{});
    return {status,issued,user:req.studioUser};
  }
  assert.equal(request(host,cookie).user,user);
  assert.equal(request(host,cookie,null,origin,{'x-forwarded-proto':'http'}).status,403);
  assert.equal(request(host,cookie,null,origin,{'x-forwarded-host':preview}).status,403);
  assert.equal(request(host,cookie,{},'https://'+preview).status,403);
  assert.equal(request('localhost',cookie).status,403);
  assert.equal(request(preview,cookie).status,401);
  const ticket=auth.ticket();
  assert.equal(request(preview,'',ticket,'https://'+preview).status,403);
  const grant=request(preview,'',ticket);
  assert.equal(grant.status,204);
  assert.equal(request(preview,'',ticket).status,401);
  assert.equal(request(preview,grant.issued).status,200);
  assert.equal(request(host,grant.issued).status,401);
  auth.cookieHeader('',true);
  assert.equal(request(host,cookie).status,401);
  assert.equal(request(preview,grant.issued).status,401);
  auth.failures=Array(8).fill(Date.now());
  await assert.rejects(auth.authenticate('owner',password),{status:429});
});
