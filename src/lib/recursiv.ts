import 'server-only';

import type { Recursiv } from '@recursiv/sdk';
import { createRecursivAuth } from '@recursiv/sdk/next';
import { SESSION_COOKIE } from './session';

// ── Per-user API key pattern ────────────────────────────────────────
// 1. Sign-up / sign-in mints a per-user API key scoped to your project
//    (the user becomes a project_member, not an organization_member).
// 2. The per-user key is stored in an HTTP-only cookie.
// 3. Every subsequent SDK call reads the cookie, builds an SDK instance
//    bound to that user's key, and acts as that user. Recursiv enforces
//    API-key scopes and project membership for platform resources. Custom
//    SQL still needs explicit row-owner predicates such as `WHERE user_id = $1`.
//
// Result: the deployed app does NOT need RECURSIV_API_KEY. There is no
// god platform key on the server. Each request is the user.
//
// `auth` reads RECURSIV_PROJECT_ID and RECURSIV_API_BASE_URL from env.
// To narrow the minted scopes (least privilege), pass `scopes: [...]` here.
export const auth = createRecursivAuth({ cookie: { name: SESSION_COOKIE } });

export { SESSION_COOKIE };

/** SDK with no API key — for unauthenticated calls. */
export async function anonSdk(): Promise<Recursiv> {
  return auth.anonSdk();
}

/** Build an SDK instance bound to a specific user's API key. */
export async function createAuthedSdk(apiKey: string): Promise<Recursiv> {
  return auth.sdkFor(apiKey);
}

/** Read the user's API key from the session cookie. Returns null if not signed in. */
export async function getSessionKey(): Promise<string | null> {
  return auth.getSessionKey();
}

/** Get an SDK instance acting as the current user. Throws if not signed in. */
export async function getAuthedSdk(): Promise<Recursiv> {
  return auth.getSdk();
}

/** Get an SDK instance acting as the current user, or null if not signed in. */
export async function tryAuthedSdk(): Promise<Recursiv | null> {
  return auth.trySdk();
}
