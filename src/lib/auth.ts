'use server';

import { redirect } from 'next/navigation';
import { auth } from './recursiv';

// Auth flows delegate to @recursiv/sdk/next (see ./recursiv.ts for the
// configured instance). The SDK mints a PROJECT-SCOPED per-user API key at
// sign-up / sign-in — the user becomes a `project_member` of your project,
// never an `organization_member` of your team workspace — and writes it to
// the httpOnly session cookie.
//
// Scopes: the SDK's DEFAULT_USER_KEY_SCOPES (broad, shared-data-app shape).
// For apps with private per-user data, pass a narrower `scopes` array to
// `createRecursivAuth` in ./recursiv.ts — see the security note on
// DEFAULT_USER_KEY_SCOPES in @recursiv/sdk/next.

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
};

export async function signUp(input: { name: string; email: string; password: string }): Promise<SessionUser> {
  const { user } = await auth.signUp(input);
  return user;
}

export async function signIn(input: { email: string; password: string }): Promise<SessionUser> {
  const { user } = await auth.signIn(input);
  return user;
}

export async function signOut() {
  await auth.signOut();
  redirect('/sign-in');
}

export async function getSession(): Promise<SessionUser | null> {
  return auth.getUser();
}

export async function requireSession(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) redirect('/sign-in');
  return user;
}
