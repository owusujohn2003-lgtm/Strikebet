import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface DecodedIdToken {
  uid: string;
  email?: string;
  name?: string;
  email_verified?: boolean;
}

export interface MinimalAdminAuth {
  verifyIdToken(token: string): Promise<DecodedIdToken>;
}

const GOOGLE_CERT_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> | null = null;
let certsExpiresAtMs = 0;

function resolveFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId?.trim()) return parsed.projectId.trim();
    }
  } catch {
    // Optional config file not present on external deployments (e.g., Vercel)
  }
  const envId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    '';
  return envId || null;
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(resolveFirebaseProjectId());
}

function base64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function fetchGoogleCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < certsExpiresAtMs) {
    return cachedCerts;
  }
  const res = await fetch(GOOGLE_CERT_URL, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Unable to fetch Google public keys (HTTP ${res.status}).`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
  const certs = (await res.json()) as Record<string, string>;
  cachedCerts = certs;
  certsExpiresAtMs = Date.now() + maxAgeSec * 1000;
  return certs;
}

/**
 * Zero-dependency cryptographic RS256 Firebase ID token verifier using Node's
 * built-in `crypto` module. Eliminates `firebase-admin`, `jwks-rsa`, and `jose`
 * (avoiding Node.js ERR_REQUIRE_ESM crashes in serverless runtimes).
 */
export async function getAdminAuth(): Promise<MinimalAdminAuth | null> {
  const projectId = resolveFirebaseProjectId();
  if (!projectId) {
    return null;
  }

  return {
    async verifyIdToken(token: string): Promise<DecodedIdToken> {
      const parts = token.split('.');
      if (parts.length !== 3) {
        throw new Error('Malformed JWT token.');
      }
      const [headerB64, payloadB64, signatureB64] = parts;
      const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
        alg?: string;
        kid?: string;
      };
      if (header.alg !== 'RS256' || !header.kid) {
        throw new Error('Unsupported JWT algorithm or missing key ID.');
      }

      const certs = await fetchGoogleCerts();
      const certPem = certs[header.kid];
      if (!certPem) {
        throw new Error('Unknown signing key ID.');
      }

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${headerB64}.${payloadB64}`);
      verifier.end();
      const signature = base64UrlDecode(signatureB64);
      if (!verifier.verify(certPem, signature)) {
        throw new Error('Invalid token signature.');
      }

      const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
        aud?: string;
        iss?: string;
        sub?: string;
        exp?: number;
        iat?: number;
        email?: string;
        name?: string;
        email_verified?: boolean;
      };

      const nowSec = Math.floor(Date.now() / 1000);
      if (payload.aud !== projectId) {
        throw new Error('Token audience mismatch.');
      }
      if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
        throw new Error('Token issuer mismatch.');
      }
      if (!payload.sub || typeof payload.sub !== 'string') {
        throw new Error('Token subject missing.');
      }
      if (!payload.exp || payload.exp <= nowSec) {
        throw new Error('Token has expired.');
      }
      if (payload.iat && payload.iat > nowSec + 300) {
        throw new Error('Token issued in the future.');
      }

      return {
        uid: payload.sub,
        email: payload.email,
        name: payload.name,
        email_verified: payload.email_verified,
      };
    },
  };
}
