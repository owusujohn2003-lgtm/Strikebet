import fs from 'fs';
import path from 'path';

export interface MinimalAdminAuth {
  verifyIdToken(token: string): Promise<{
    uid: string;
    email?: string;
    name?: string;
    email_verified?: boolean;
  }>;
}

let cachedAuth: MinimalAdminAuth | null | undefined;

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

/**
 * Lazily loads and initializes Firebase Admin Auth ONLY when actually needed
 * (e.g., /api/auth/firebase-sync). Never throws or runs at cold-start module load,
 * so deployments without Firebase (such as Vercel) start cleanly.
 */
export async function getAdminAuth(): Promise<MinimalAdminAuth | null> {
  if (cachedAuth !== undefined) return cachedAuth;
  const projectId = resolveFirebaseProjectId();
  if (!projectId) {
    cachedAuth = null;
    return null;
  }

  try {
    const appPkg = 'firebase-admin/app';
    const authPkg = 'firebase-admin/auth';
    const appMod = (await import(appPkg)) as {
      getApps: () => unknown[];
      getApp: () => unknown;
      initializeApp: (opts: { projectId: string }) => unknown;
    };
    const authMod = (await import(authPkg)) as {
      getAuth: (app: unknown) => MinimalAdminAuth;
    };
    const adminApp = appMod.getApps().length
      ? appMod.getApp()
      : appMod.initializeApp({ projectId });
    cachedAuth = authMod.getAuth(adminApp);
    return cachedAuth;
  } catch (err) {
    console.warn(
      '[auth] Optional Firebase Admin SDK unavailable:',
      err instanceof Error ? err.message : 'unknown'
    );
    cachedAuth = null;
    return null;
  }
}
