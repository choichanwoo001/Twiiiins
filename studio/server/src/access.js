import { AdminAuth } from './admin.js';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { StudioAuth } from './auth.js';

const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function required(env, name, pattern) {
  const value = env[name]?.trim();
  if (!value || !pattern.test(value)) throw new Error('Missing or invalid ' + name);
  return value;
}

export function loadAuth(env = process.env) {
  const mode = env.STUDIO_AUTH_MODE || (env.NODE_ENV === 'production' ? 'cloudflare' : 'local');
  if (mode === 'admin') return new AdminAuth(env);
  if (mode === 'cloudflare') return new AccessAuth(env);
  if (mode === 'local' && env.NODE_ENV !== 'production') return new StudioAuth();
  throw new Error('Invalid STUDIO_AUTH_MODE. Production requires cloudflare or admin.');
}

export class AccessAuth {
  mode = 'cloudflare';

  constructor(env, keySet) {
    const team = required(env, 'CF_ACCESS_TEAM', /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
    this.issuer = 'https://' + team + '.cloudflareaccess.com';
    this.audience = required(env, 'CF_ACCESS_AUD', /^[a-f0-9]{64}$/i);
    this.email = required(env, 'STUDIO_ADMIN_EMAIL', /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/).toLowerCase();
    this.host = required(env, 'STUDIO_HOST', domain);
    this.preview = required(env, 'STUDIO_PREVIEW_HOST', domain);
    if (this.host === this.preview) throw new Error('Preview requires a separate hostname.');
    if (env.STUDIO_GIT_PUSH_ENABLED === 'true') throw new Error('Git push disabled for this deployment.');
    this.aiEnabled = env.STUDIO_SERVER_AI_ENABLED === 'true';
    this.keys = keySet ?? createRemoteJWKSet(new URL(this.issuer + '/cdn-cgi/access/certs'), {
      timeoutDuration: 5000, cooldownDuration: 30000, cacheMaxAge: 600000
    });
  }

  middleware() {
    return async (req, res, next) => {
      const host = req.get('host')?.toLowerCase();
      res.set('Cache-Control', 'private, no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Referrer-Policy', 'no-referrer');
      const deny = (status, error, message) => {
        if (req.get('sec-fetch-dest') === 'document') {
          return res.status(status).type('html').send(
            '<!doctype html><html lang="ko"><meta charset="utf-8"><title>Studio 접속 안내</title>' +
            '<body style="background:#111113;color:#eee;font:16px system-ui;padding:10%">' +
            '<h2>TWIIIINS STUDIO</h2><p>' + message + '</p>' +
            '<a style="color:#c4a484" href="/cdn-cgi/access/logout">다른 계정으로 로그인</a></body></html>');
        }
        return res.status(status).json({ error, message });
      };
      if (host !== this.host && host !== this.preview) return deny(403, 'HOST_DENIED', '승인된 주소로 접속하세요.');
      const preview = host === this.preview;
      res.set('Content-Security-Policy', preview
        ? 'frame-ancestors https://' + this.host + "; object-src 'none'; base-uri 'self'; form-action 'self'"
        : "frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
      if (!['GET', 'HEAD'].includes(req.method) &&
          (preview || req.get('origin') !== 'https://' + this.host || !req.is('application/json'))) {
        return deny(403, 'ORIGIN_DENIED', '요청 출처를 확인할 수 없습니다.');
      }
      const token = req.get('cf-access-jwt-assertion');
      if (!token) return deny(401, 'ACCESS_REQUIRED', 'Cloudflare Access 로그인이 필요합니다.');
      let payload;
      try {
        ({ payload } = await jwtVerify(token, this.keys, {
          issuer: this.issuer, audience: this.audience, algorithms: ['RS256'],
          requiredClaims: ['exp', 'iat', 'sub', 'email'], maxTokenAge: '24h'
        }));
      } catch (err) {
        if (err.code === 'ERR_JWKS_TIMEOUT' || !err.code?.startsWith('ERR_J')) {
          return deny(503, 'ACCESS_UNAVAILABLE', '인증 서비스에 연결할 수 없습니다. 잠시 후 다시 시도하세요.');
        }
        return deny(401, 'ACCESS_INVALID', '인증이 만료되었거나 유효하지 않습니다. 다시 로그인하세요.');
      }
      if (payload.type !== 'app' || typeof payload.sub !== 'string' || !payload.sub ||
          typeof payload.email !== 'string' || payload.email.toLowerCase() !== this.email) {
        return deny(403, 'ADMIN_ONLY', '등록된 관리자만 접속할 수 있습니다.');
      }
      req.studioUser = { username: 'studio-admin', displayName: '관리자', role: 'DEVELOPER' };
      req.accessExpires = Math.min(payload.exp, payload.iat + 86400);
      req.isPreview = preview;
      next();
    };
  }
}
