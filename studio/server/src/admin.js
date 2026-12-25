import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

const derive = promisify(scrypt);
const hash = (password, salt) => derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192*1024*1024 });
const validName = value => typeof value === 'string' && /^[a-zA-Z0-9_.-]{3,40}$/.test(value);
const file = new URL('../../run/admin.json',import.meta.url);
const cookie = '__Host-studio';
const ttl = 8 * 3600;
const random = () => randomBytes(32).toString('base64url');

export async function createAccount(username, password) {
  if (!validName(username)) throw Error('아이디는 영문, 숫자, 점, 밑줄, 하이픈으로 3~40자 입력하세요.');
  if (typeof password !== 'string' || password.trim().length < 16 || password.length > 256)
    throw Error('다른 곳에서 쓰지 않는 16~256자 비밀번호가 필요합니다.');
  const salt = random();
  return { username, salt, digest: (await hash(password,salt)).toString('hex') };
}

export class AdminAuth {
  mode = 'admin';
  failures = [];
  checking = false;

  constructor(env, account = JSON.parse(fs.readFileSync(file,'utf8'))) {
    if (!validName(account?.username) || !/^[\w-]{43}$/.test(account.salt) || !/^[a-f0-9]{128}$/.test(account.digest))
      throw Error('Invalid Studio administrator file');
    const host = env.STUDIO_HOST;
    if (host !== 'studio.twiiiins.com' || env.STUDIO_PREVIEW_HOST !== 'preview-studio.twiiiins.com' ||
        env.STUDIO_GIT_PUSH_ENABLED !== 'false' || !['true','false'].includes(env.STUDIO_TUNNEL_ENABLED) ||
        env.STUDIO_CONTAINER === 'true') throw Error('Check administrator host and server settings.');
    this.account = account;
    this.host = host;
    this.preview = env.STUDIO_PREVIEW_HOST;
    this.aiEnabled = env.STUDIO_SERVER_AI_ENABLED === 'true';
  }

  async authenticate(username,password) {
    this.failures = this.failures.filter(time => time > Date.now()-900000);
    if (this.checking || this.failures.length >= 8) {
      const err = new Error('로그인 시도가 많습니다. 잠시 후 다시 시도하세요.');
      err.status = 429;
      throw err;
    }
    this.checking = true;
    try {
      const valid = typeof password === 'string' && password.length <= 256;
      const result = await hash(valid ? password : '',this.account.salt);
      if (!timingSafeEqual(result,Buffer.from(this.account.digest,'hex')) || !valid || username !== this.account.username) {
        this.failures.push(Date.now());
        return null;
      }
      this.failures = [];
      // Use a stable internal identity, even when the login name changes.
      return {username:'studio-admin',displayName:'관리자',role:'DEVELOPER'};
    } finally { this.checking = false; }
  }

  signSession(user) {
    this.session = { token:random(), user, preview:random(), expires:Date.now() + ttl*1000 };
    return this.session.token;
  }

  cookieHeader(token, clear = false) {
    if (clear) this.session = null;
    return cookie+'='+(clear?'':token)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+(clear?0:ttl);
  }

  ticket() {
    const value = random();
    this.session.ticket = {value, expires:Date.now()+30000};
    return value;
  }

  middleware() {
    return (req,res,next) => {
      const host = req.get('host')?.toLowerCase();
      const preview = host === this.preview;
      const deny = (status,error) => res.status(status).json({error});
      res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Strict-Transport-Security':'max-age=31536000','Cross-Origin-Resource-Policy':preview?'same-site':'same-origin'});
      // The tunnel preserves Host; a second forwarded host is optional.
      const forwarded = req.get('x-forwarded-host');
      res.set('X-Robots-Tag','noindex, nofollow');
      if ((!preview && host !== this.host) || req.get('x-forwarded-proto') !== 'https' ||
          (forwarded !== undefined && forwarded.toLowerCase() !== host)) return deny(403,'HOST_DENIED');
      const origin = 'https://' + this.host;
      res.set('Content-Security-Policy',preview
        ? "frame-ancestors "+origin+"; object-src 'none'; base-uri 'self'; form-action 'none'; worker-src 'none'; connect-src 'self'; script-src 'self' 'unsafe-inline'"
        : "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; script-src 'self'; connect-src 'self' https://"+this.preview+"; frame-src https://"+this.preview+" https://twiiiins.com");
      if (preview && req.method === 'POST' && req.path === '/__session' &&
          req.get('origin') === origin && req.is('text/plain')) {
        res.set({'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'});
        const session = this.session;
        if (!session?.ticket || session.expires <= Date.now() || session.ticket.expires <= Date.now() ||
            session.ticket.value !== req.body) return deny(401,'INVALID_TICKET');
        delete session.ticket;
        res.set('Set-Cookie','__Host-preview='+session.preview+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+ttl);
        return res.sendStatus(204);
      }
      const read = ['GET','HEAD'].includes(req.method);
      if (!preview && req.get('sec-fetch-site')==='same-site' && req.path.startsWith('/api/'))
        return deny(403,'ORIGIN_DENIED');
      if (!read && (preview || req.method !== 'POST' || req.get('origin') !== origin || !req.is('application/json')))
        return deny(403,'ORIGIN_DENIED');
      const key = preview ? '__Host-preview' : cookie;
      const token = req.get('cookie')?.split(/;\s*/).find(item=>item.startsWith(key+'='))?.slice(key.length+1);
      const loggedIn = this.session && this.session.expires > Date.now() && token === (preview ? this.session.preview : this.session.token);
      if (!loggedIn && (preview || !(read ? /^\/(?:assets\/[^/]+)?$/.test(req.path) : req.path === '/api/studio/auth/login')))
        return deny(401,'UNAUTHORIZED');
      req.isPreview = preview;
      if (loggedIn && !preview) {
        req.studioUser = this.session.user;
        req.accessExpires = this.session.expires / 1000;
      }
      next();
    };
  }
}

if (import.meta.main) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Run in an interactive server terminal.');
  fs.mkdirSync(new URL('.',file), {recursive:true,mode:0o700});
  if (fs.existsSync(file)) throw Error('Administrator already exists. Stop Studio and move run/admin.json before resetting.');
  const output = new Writable({write(_chunk,_encoding,done){done();}});
  const rl = createInterface({input:process.stdin,output,terminal:true});
  const ask = async prompt => {
    process.stdout.write(prompt);
    const value = await rl.question('');
    process.stdout.write('\n');
    return value;
  };
  try {
    const username = await ask('관리자 아이디 (입력 숨김, 기본 admin) > ') || 'admin';
    const password = await ask('관리자 비밀번호 (16자 이상, 입력 숨김) > ');
    if (password !== await ask('비밀번호 확인 > ')) throw Error('비밀번호가 일치하지 않습니다.');
    fs.writeFileSync(file,JSON.stringify(await createAccount(username,password)),{flag:'wx',mode:0o600});
    console.log('관리자 한 명을 등록했습니다.');
  } finally { rl.close(); }
}
