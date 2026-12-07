import crypto from 'node:crypto';

const COOKIE_NAME = 'twiiiins_studio_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function parseCookies(header = '') {
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

export function loadUsers() {
  const raw = process.env.STUDIO_USERS_JSON;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through to dev defaults
    }
  }
  return [
    { username: 'editor', password: 'editor-dev-password', role: 'EDITOR', displayName: 'Twiiiins 편집자' },
    { username: 'dev', password: 'dev-password', role: 'DEVELOPER', displayName: '개발자' }
  ];
}

export class StudioAuth {
  constructor(secret = process.env.STUDIO_SESSION_SECRET || 'twiiiins-studio-local-dev-secret') {
    this.secret = secret;
    this.users = loadUsers();
  }

  authenticate(username, password) {
    const user = this.users.find((u) => u.username === username && u.password === password);
    if (!user) return null;
    return { username: user.username, role: user.role, displayName: user.displayName || user.username };
  }

  signSession(user) {
    const payload = {
      username: user.username,
      role: user.role,
      displayName: user.displayName,
      exp: Date.now() + SESSION_TTL_MS
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', this.secret).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifySession(token) {
    if (!token || !token.includes('.')) return null;
    const [encoded, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', this.secret).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!payload.exp || payload.exp < Date.now()) return null;
      return { username: payload.username, role: payload.role, displayName: payload.displayName };
    } catch {
      return null;
    }
  }

  cookieHeader(token, clear = false) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    if (clear) {
      return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
    }
    const maxAge = Math.floor(SESSION_TTL_MS / 1000);
    return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
  }

  middleware() {
    return (req, _res, next) => {
      const cookies = parseCookies(req.headers.cookie || '');
      req.studioUser = this.verifySession(cookies[COOKIE_NAME]);
      next();
    };
  }
}

export function requireAuth(req, res, next) {
  if (!req.studioUser) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: '로그인이 필요합니다.' });
  }
  next();
}

export function requireDeveloper(req, res, next) {
  if (!req.studioUser) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: '로그인이 필요합니다.' });
  }
  if (req.studioUser.role !== 'DEVELOPER') {
    return res.status(403).json({ error: 'FORBIDDEN', message: '개발자 권한이 필요한 작업입니다.' });
  }
  next();
}
