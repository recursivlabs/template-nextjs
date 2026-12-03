# CLAUDE.md — Next.js + Recursiv starter

> **Read this file before writing any code in this project.**
> It tells you how to use the Recursiv SDK correctly so the app gets working auth, AI, storage, database, and chat without re-inventing infrastructure.
> For the full SDK reference (every resource, every method, every example), see `SDK.md` in this same folder.

## Golden rules

| Need | Use | Do **NOT** use |
|------|-----|----------------|
| User auth (sign up, sign in, sessions) | `createRecursivAuth` from `@recursiv/sdk/next` (per-user API key in cookie) | NextAuth, Auth.js, Clerk, raw fetch to `/api/auth/*` |
| AI chat / agents | `r.agents.create` + `r.agents.chat` / `r.agents.chatStream` | OpenAI / Anthropic SDK directly, Vercel AI SDK with raw model calls |
| Structured app data (tables, records) | `r.databases.ensure` + `r.databases.query` | Prisma, Drizzle, raw `pg`, Supabase, Postgres-on-Vercel |
| File uploads / images | `r.storage.ensureBucket` + presigned URLs | UploadThing, S3 directly, Vercel Blob |
| Messaging between users | `r.chat` | Custom WebSocket layer, Pusher, Ably |
| Social feeds, reactions | `r.posts` + `r.communities` + `r.tags` | Custom social tables in `r.databases` |
| Multi-tenant (each customer = own workspace) | `r.organizations` + scoped per-user keys | Custom user-group tables, schema-per-tenant |
| Transactional email | `r.email.send` | Resend / SendGrid directly |
| Receive webhooks (Stripe, GitHub, etc.) | `r.webhooks.register` | Custom webhook server |
| Server-side cron / scheduled jobs | `r.jobs.create` | Vercel Cron, external cron services |
| Persistent agent memory | `r.memory` (facts, decisions, search) | Storing knowledge in `r.posts` or `r.databases` |

**The whole point**: one SDK, every backend service. If you reach for a non-Recursiv solution, stop and use the Recursiv resource above instead. The platform handles infra so the app can focus on product.

---

## Next.js patterns in this template

### 1. The SDK is per-user — no platform API key on the server

This template uses the **per-user API key** pattern (same as Kempt, Alua, Dibs, Minds):

- At **sign-up**, the app calls `auth.signUp(...)` (from `@recursiv/sdk/next`). Recursiv creates the user AND a per-user API key scoped to your project.
- The per-user key goes into an **HTTP-only cookie** (the SDK writes it).
- Every subsequent SDK call reads the cookie, builds an SDK instance bound to the user's key, and acts as that user.

The deployed app **does not need `RECURSIV_API_KEY`**. There is no god platform key on the server. Each request is made with that user's project-scoped key. Recursiv enforces project membership and API-key scopes, not per-row ownership for your custom SQL. Any table with private user data must include an owner column such as `user_id`, and every read/update/delete must filter by that owner.

```typescript
// src/lib/recursiv.ts — already wired
import 'server-only';
import { createRecursivAuth } from '@recursiv/sdk/next';
import { SESSION_COOKIE } from './session';

// Reads RECURSIV_PROJECT_ID + RECURSIV_API_BASE_URL from env.
export const auth = createRecursivAuth({ cookie: { name: SESSION_COOKIE } });

export const getAuthedSdk = () => auth.getSdk();     // throws when signed out
export const tryAuthedSdk = () => auth.trySdk();     // null when signed out
```

(`SESSION_COOKIE` lives in `src/lib/session.ts`, an import-free module, so `middleware.ts` can gate routes with a plain cookie-presence check without pulling the SDK into the edge bundle.)

Every server-side file that needs the SDK calls `getAuthedSdk()`. The SDK must **never** be imported into a client component. Use it only from:
- Server Components (default in App Router)
- Server Actions (`'use server'`)
- Route handlers (`app/**/route.ts`)

### 2. Auth: `@recursiv/sdk/next` + cookie

Sign-in/sign-up server actions delegate to the configured `auth` instance — one call creates the user, mints the per-user key, and writes the HTTP-only cookie:

```typescript
// src/lib/auth.ts (already wired)
'use server';
import { redirect } from 'next/navigation';
import { auth } from './recursiv';

export async function signUp(input: { name: string; email: string; password: string }) {
  const { user } = await auth.signUp(input);
  return user;
}

export async function signOut() {
  await auth.signOut();
  redirect('/sign-in');
}
```

Scopes default to the SDK's `DEFAULT_USER_KEY_SCOPES` (broad, shared-data-app shape). To narrow them (least privilege for private-data apps), pass `scopes: [...]` to `createRecursivAuth` in `src/lib/recursiv.ts`.

**Project-scoped, not org-scoped.** The per-user key is bound to your project via `projectId`. The user becomes a `project_member`, not an `organization_member` of your workspace — they can use the app and create per-user agents (`r.agents.create({ project_id })`) without being added to your team. This is the right shape for app customers; reserve `organizationId` for keys that belong to teammates who manage the workspace itself.

When you add a new SDK surface beyond the defaults, add the scope via the `scopes` option of `createRecursivAuth`. Existing users will need to re-authenticate to get the new scope.

### 2a. `'use server'` vs `import 'server-only'` — pick the right one

Two directives, two different jobs. Picking the wrong one is the single most common build break in this template:

| Directive | Where to use it | Constraint | What it actually does |
|---|---|---|---|
| `'use server'` at top of file | A file whose **only** purpose is exporting Server Actions | **Every export in the file must be an async function.** A sync helper, a constant, even a sync type-helper export will fail the build. | Marks the exports as RPC-callable from client components (`<form action={...}>`, `useTransition`). |
| `import 'server-only'` at top of file | Any other server-only file: libraries, schema builders, helpers, sync utilities | None — exports can be any shape | Throws at build time if the file is ever imported into a client component. Pure compile-time guard. |

Rule of thumb: if a client component will `import { foo } from '@/actions/foo'` and call `foo(formData)`, that file gets `'use server'`. Everything else — `lib/db.ts`, `lib/auth.ts`, any helper module with a sync export — gets `import 'server-only'`.

If you write `export function buildSystemPrompt(...)` (sync) in a `'use server'` file, the build will fail with *"Server Actions must be async functions"*. Move the helper to a `server-only` module and import it from the action.

### 3. Server Actions are the default for mutations

Sign up, sign in, posting data, uploading files — all happen in Server Actions. Client components call them directly.

```typescript
// src/actions/notes.ts
'use server';
import { query } from '@/lib/db';
import { requireSession } from '@/lib/auth';

export async function createNote(formData: FormData) {
  const user = await requireSession();
  await query('INSERT INTO notes (title, body, user_id) VALUES ($1, $2, $3)', [
    formData.get('title'), formData.get('body'), user.id,
  ]);
}
```

```tsx
// src/components/note-form.tsx
'use client';
import { createNote } from '@/actions/notes';

export function NoteForm() {
  return (
    <form action={createNote}>
      <input name="title" /><textarea name="body" /><button>Save</button>
    </form>
  );
}
```

### 4. Pages that hit the SDK must opt out of static prerender

Next.js tries to statically prerender Server Components at build time. Pages that call the SDK at render time will fail because the build environment has no auth state. Add `export const dynamic = 'force-dynamic'` to every page that touches the SDK:

```tsx
// src/app/notes/page.tsx
import { listNotes } from '@/actions/notes';

export const dynamic = 'force-dynamic'; // ← required

export default async function NotesPage() {
  const notes = await listNotes();
  return <NoteList notes={notes} />;
}
```

### 5. Streaming responses use Route Handlers

Agent chat streams come back via a Route Handler that pipes the SDK's SSE stream to the client.

```typescript
// src/app/api/agents/[id]/stream/route.ts (already wired)
import { getAuthedSdk } from '@/lib/recursiv';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const { message } = await req.json();
  const sdk = await getAuthedSdk();
  const stream = sdk.agents.chatStream(params.id, { message });

  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      for await (const chunk of stream) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      }
      controller.close();
    },
  });

  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}
```

### 6. Project + database provisioning happens at app startup

A Recursiv project owns one Postgres database. Provision it once (idempotent) and reuse:

```typescript
// src/lib/db.ts — already wired
'use server';
import { getAuthedSdk } from './recursiv';

const PROJECT_ID = process.env.RECURSIV_PROJECT_ID!;
const DB_NAME = 'default';

let _ensured = false;
export async function ensureDb() {
  if (_ensured) return;
  const sdk = await getAuthedSdk();
  await sdk.databases.ensure({ project_id: PROJECT_ID, name: DB_NAME });
  _ensured = true;
}

export async function query<T = any>(sql: string, params?: any[]): Promise<T[]> {
  await ensureDb();
  const sdk = await getAuthedSdk();
  const { data } = await sdk.databases.query({
    project_id: PROJECT_ID, database_name: DB_NAME, sql, params,
  });
  return data.rows as T[];
}
```

The helper above only sends SQL through the user's Recursiv key. It does not rewrite SQL or add owner predicates. For private app data, follow the `src/actions/notes.ts` pattern: create a `user_id` column, insert `requireSession().id`, read with `WHERE user_id = $1`, and update/delete with both `id` and `user_id`.

---

## What's already wired in this template

| Surface | Files | Demo route |
|---------|-------|------------|
| **Auth** (sign up / sign in / session / sign out) | `src/lib/auth.ts`, `src/app/(auth)/sign-in/page.tsx`, `src/app/(auth)/sign-up/page.tsx` | `/sign-in`, `/sign-up` |
| **Database** (Postgres via `r.databases`) | `src/lib/db.ts`, `src/actions/notes.ts`, `src/app/notes/page.tsx` | `/notes` |
| **Storage** (file uploads via `r.storage`) | `src/lib/storage.ts`, `src/actions/upload.ts`, `src/app/upload/page.tsx` | `/upload` |
| **Agents** (AI chat with streaming) | `src/lib/recursiv.ts`, `src/actions/agents.ts`, `src/app/api/agents/[id]/stream/route.ts`, `src/app/agents/page.tsx` | `/agents` |
| **Chat** (user-to-user messaging) | `src/lib/chat.ts`, `src/actions/chat.ts`, `src/app/messages/page.tsx` | `/messages` |
| **Social posts** (feeds + composer) | `src/actions/posts.ts`, `src/app/feed/page.tsx` | `/feed` |
| **Sandbox** (run code remotely) | `src/actions/sandbox.ts`, `src/app/sandbox/page.tsx` | `/sandbox` |

New tables: app users' database role can read and write rows but cannot `CREATE TABLE`. provision_app creates the starter `notes` table; create any new table once as the project owner (MCP `run_sql_query`), not from app code at request time.

Every page works out of the box once `.env.local` is set with `RECURSIV_PROJECT_ID`. `RECURSIV_ORG_ID` is only needed if you're calling org-level resources from server actions (rare for app-customer flows). **No `RECURSIV_API_KEY` needed** — each user's per-user key is created at sign-up and stored in their cookie.

---

## Adding a new feature — the recipe

When the user asks for something this template doesn't cover (e.g. "add Stripe checkout," "add transactional email," "make it multi-tenant"):

1. **Find the right Recursiv resource** in the golden-rules table at the top of this file. If it's not there, open `SDK.md` and search.
2. **Add the scope** to the `scopes` option of `createRecursivAuth` in `src/lib/recursiv.ts` if it's not in the SDK's `DEFAULT_USER_KEY_SCOPES` (and document that existing users need to re-auth).
3. **Add a server action** under `src/actions/<feature>.ts`. Mark with `'use server'`, call `getAuthedSdk()` to get the user-scoped SDK, and `requireSession()` if the user must be signed in.
4. **Add a UI route** under `src/app/<feature>/page.tsx` with `export const dynamic = 'force-dynamic'`. Server Component for reads, client form components for writes.
5. **Add a nav link** to `src/components/nav.tsx` so it's discoverable.
6. **Update this file** with the new row in the "What's already wired" table.

### Common asks and what they map to

| User asks for | Recursiv resource | Recipe |
|---------------|-------------------|--------|
| "Add Google sign-in" | `r.auth` (OAuth via Recursiv) | Add OAuth provider in Recursiv org settings, add a redirect button to the sign-in page |
| "Add a Stripe checkout" | `r.webhooks` + `r.email` for receipts | Register webhook for `checkout.session.completed`, send confirmation email via `r.email.send` |
| "Make it multi-tenant" | `r.organizations` | Each customer creates an org via `r.organizations.create`. Recursiv SDK org resources enforce org membership; custom SQL tables still need explicit `organization_id` / `user_id` predicates. |
| "Send a daily summary email" | `r.jobs.create` + `r.email.send` | Server-side cron job that queries the DB and sends email |
| "Remember user preferences" | `r.memory.facts.add` | Persist facts scoped to `project_id` and user |
| "Receive incoming Stripe webhooks" | `r.webhooks.register` | Handler runs in Recursiv sandbox, no extra infra |

---

## Environment variables

```bash
# .env.local — required
RECURSIV_PROJECT_ID=proj_...   # owns your Postgres + storage buckets; per-user
                               # API keys are scoped to this project; agents
                               # created at sign-up are bound to this project
                               # via `r.agents.create({ project_id })`.

# optional
RECURSIV_AGENT_ID=...          # the app's assistant on /agents; provision_app
                               # creates it and sets this for you.
RECURSIV_ORG_ID=org_...        # only needed when the app talks to org-level
                               # resources from server actions. Most app-customer
                               # flows do not.
RECURSIV_API_BASE_URL=         # only for staging / self-host
```

There is intentionally **no `RECURSIV_API_KEY`** — this template uses the per-user API key pattern. Use the Recursiv MCP from Claude Desktop to provision the project rather than copy-pasting IDs by hand.

---

## When you're stuck

- **`SDK.md`** in this folder is the full reference — every resource, every method, every working example. Search it first.
- **`https://docs.recursiv.io`** has tutorials and platform deep-dives.
- The Recursiv MCP (200+ tools) covers most platform operations.

If a Recursiv resource doesn't exist for what you need, that's a signal to ask the user — don't reach for a non-Recursiv alternative without flagging it explicitly.
