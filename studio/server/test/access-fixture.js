import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { AccessAuth } from '../src/access.js';

export const env = {
  NODE_ENV: 'production', STUDIO_AUTH_MODE: 'cloudflare', CF_ACCESS_TEAM: 'studio-test',
  CF_ACCESS_AUD: '1'.repeat(64), STUDIO_ADMIN_EMAIL: 'admin@example.test',
  STUDIO_HOST: 'studio.example.test', STUDIO_PREVIEW_HOST: 'preview.example.test'
};

export async function fixture(options = {}) {
  const pair = await generateKeyPair('RS256');
  const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'test' }] });
  const auth = new AccessAuth({ ...env, ...options }, keys);
  const issue = async (overrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      iss: auth.issuer, aud: [auth.audience], sub: 'test-user', email: auth.email,
      type: 'app', iat: now, exp: now + 3600, ...overrides
    }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(pair.privateKey);
  };
  return { auth, issue };
}
