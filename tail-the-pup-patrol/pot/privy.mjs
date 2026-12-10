// A copy of sponsor-slots/server/privy.mjs: the Tail banner service checks the brain's Privy sign-in the same way
// (the same admin.json), for its takedown endpoint. Keep the two the same.
// Verifies a Privy access token (an ES256 JWT) with Node's own crypto: no dependencies.
//
// A token passes only if all of these hold:
//   - the header says ES256, and the signature checks out against the app's
//     verification key (pinned in the config, never fetched);
//   - iss is "privy.io", aud is the app ID, and it hasn't expired;
//   - sub (the user's Privy DID) is on the allowlist.
// Anything malformed or unsigned is 401; a valid token for someone else is 403.
import crypto from 'node:crypto';

const SKEW = 60; // seconds of clock skew allowed on iat/nbf

function b64json(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

export function loadKey(pem) {
  const key = crypto.createPublicKey(pem);
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('the Privy verification key must be an EC P-256 public key');
  }
  return key;
}

export function verifyToken(token, { appId, key, allowed, now = Date.now() / 1000 }) {
  const deny = (status, reason) => ({ ok: false, status, reason });
  if (typeof token !== 'string' || token.length > 4096) return deny(401, 'no token');
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return deny(401, 'malformed token');

  let header, claims;
  try {
    header = b64json(parts[0]);
    claims = b64json(parts[1]);
  } catch {
    return deny(401, 'malformed token');
  }
  if (header?.alg !== 'ES256') return deny(401, 'wrong algorithm');

  const sig = Buffer.from(parts[2], 'base64url');
  if (sig.length !== 64) return deny(401, 'bad signature');
  let good = false;
  try { good = crypto.verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key, dsaEncoding: 'ieee-p1363' }, sig); } catch { good = false; }
  if (!good) return deny(401, 'bad signature');

  if (claims?.iss !== 'privy.io') return deny(401, 'wrong issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(appId)) return deny(401, 'wrong audience');
  if (typeof claims.exp !== 'number' || claims.exp <= now) return deny(401, 'expired');
  if (typeof claims.iat === 'number' && claims.iat > now + SKEW) return deny(401, 'issued in the future');
  if (typeof claims.nbf === 'number' && claims.nbf > now + SKEW) return deny(401, 'not yet valid');
  if (typeof claims.sub !== 'string' || !allowed.includes(claims.sub)) return deny(403, 'not allowed');
  return { ok: true, sub: claims.sub };
}
