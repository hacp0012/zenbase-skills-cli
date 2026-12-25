---
name: zenbase-sdk-integration
description: >-
  Guides AI agents when integrating the @hacp0012/zenbase-sdk client in JavaScript, TypeScript,
  React, Next.js, Vue, Svelte, or Node.js applications connected to a Zenbase BaaS backend.
  Use when initializing Zenbase, querying NoSQL JSON1 collections, generating TypeScript
  types from Zenbase schemas, implementing tenant authentication (password, email OTP, or SMS OTP),
  sending server-side SMS Push / bulk SMS campaigns (zb.sms), uploading files to Zenbase Storage
  or ZenbaseBlob, or invoking JS/PHP Web Functions (sync, async, or scheduled).
---

# Zenbase SDK Integration (`@hacp0012/zenbase-sdk`)

Use this workflow whenever building or updating an application that consumes a Zenbase backend via `@hacp0012/zenbase-sdk`.

## 1. Security & Client Initialization Rules

- **Browser / frontend / mobile clients**: ALWAYS use the **public key (`zb_pub_...`)** via public env vars (e.g., `VITE_ZENBASE_PUBLIC_KEY`, `NEXT_PUBLIC_ZENBASE_PUBLIC_KEY`). Access is enforced by the app's CORS allowlist.
- **Server-side only (Node.js, API routes, workers, scripts)**: Use the **secret key (`zb_sec_...`)** from server-only env vars (`ZENBASE_SECRET_KEY`). NEVER expose `zb_sec_...` in client bundles, logs, or committed files.
- **Endpoint normalization**: Pass the base URL via an environment variable such as `VITE_ZENBASE_ENDPOINT` or `ZENBASE_ENDPOINT` (e.g., `https://api.example.com`); the SDK appends `/api/v1` automatically.

```typescript
import { Zenbase } from '@hacp0012/zenbase-sdk';

// Client (browser)
export const zb = new Zenbase({
  endpoint: import.meta.env.VITE_ZENBASE_ENDPOINT,
  apiKey: import.meta.env.VITE_ZENBASE_PUBLIC_KEY, // zb_pub_...
});

// Server (Node.js / API route only)
export const zbAdmin = new Zenbase({
  endpoint: process.env.ZENBASE_ENDPOINT!,
  apiKey: process.env.ZENBASE_SECRET_KEY!, // zb_sec_...
  timeoutMs: 10000,
});
```

## 2. Schema-First Typing Workflow (When Zenbase MCP Is Connected)

Before writing collection queries or TypeScript interfaces:
1. Inspect the live app via MCP: call `list_collections` and `get_collection_schema` (or read `zenbase://collections/{collection}/schema` and `zenbase://docs/sdk-js`).
2. Generate TypeScript interfaces matching each collection's real `fields` (`string`, `number`, `boolean`, `object`, `array`, `blob` -> `ZenbaseBlobValue`).
3. Pass the interface as the generic argument to `zb.collection<T>('name')`.

```typescript
import type { ZenbaseDocument } from '@hacp0012/zenbase-sdk';

export interface Product {
  name: string;
  price: number;
  in_stock: boolean;
}

const { data, error } = await zb
  .collection<Product>('products')
  .where('in_stock', '==', true)
  .orderBy('created_at', 'desc')
  .paginate({ page: 1, perPage: 20 });
```

## 3. Standard Error Handling (`{ data, error }`)

Every async SDK method returns `{ data, error, meta? }` instead of throwing on API failures.
- ALWAYS check `if (error)` before reading `data`.
- Note on `.get()` / `.select()`: returns an iterable hybrid `ZenbaseQueryResult<T>` that also exposes `.data` and `.error`. Prefer destructuring `const { data, error } = await zb.collection<T>('items').get()` for explicit error handling.

## 4. Module Cheat Sheet & Pitfalls

### Database (`zb.collection<T>(name)` / `zb.database`)
- Supported `where` operators: `'=='`, `'='`, `'!='`, `'<>'`, `'>'`, `'>='`, `'<'`, `'<='`, `'contains'`, `'like'`, `'in'` (shorthands: `.whereIn(field, values)`, `.whereContains(field, value)`).
- **Security Rules (RLS)**: When using `zb_pub_...`, structural DDL endpoints (`POST/DELETE /collections`, `PUT /schema`, `GET/PUT /rules`) require `zb_sec_...`, and CRUD calls are evaluated against the collection's security rules (`list` filters automatically via SQLite JSON1; forbidden calls return HTTP `403`). Ensure the user is signed in (`zb.auth`) and includes ownership fields (e.g., `user_id`) when required by rules. Consult `zenbase://docs/database-rules` for details.
- `.limit(n)` is capped at `1000` server-side. Use `.paginate()` for UI lists.
- `.update(id, partial)` merges top-level JSON keys by default. Use `.replace(id, fullDoc)` or `.update(id, fullDoc, true)` only when intentional full replacement is needed.
- Binary fields in documents: use `ZenbaseBlob` (`zb.blob.fromBlob()`, `fromUint8Array()`, `fromBase64()`, `toDataUrl()`, `isBlob()`) for small embedded payloads; prefer `zb.storage` for user files and media.

### Authentication (`zb.auth`)
- Methods: `signUp(email, password)`, `signInWithPassword(email, password)` (alias `signIn`), `sendOtp(email)` -> `verifyOtp(email, code)`, **SMS OTP**: `sendSmsOtp(phone, { name? })` -> `verifySmsOtp(phone, code)` (requires SMS OTP enabled in the app Dashboard + owner SMS credits), `forgotPassword(email, { redirectUrl? })` -> `verifyPasswordReset({ email?, code?, token? })` -> `resetPassword({ email?, code?, token?, newPassword, signIn? })`, `getUser()`, `updatePassword(current, next)` (no `current` needed within 10 min after `verifyOtp`), `signOut()`.
- **Never roll custom Auth on a NoSQL `users` collection**: always register and authenticate end-users through `zb.auth` (or MCP `create_tenant_user`) so accounts live in `auth_users`, appear in the Auth dashboard, and issue real `zb_token_...` sessions honored by RLS (`auth.uid`) and Web Functions (`context.auth`). Keep extra user attributes (role, phone, bio, avatar — never passwords) in a `profiles` collection linked by `user_id`.
- Need a custom-branded password reset email or SMS/WhatsApp delivery? Orchestrate it in a Web Function using `context.auth.generatePasswordReset(email, { redirectUrl? })` + `context.mail` / `context.http` (alongside `forgotPassword`, `verifyPasswordReset`, `resetPassword`).
- After sign-in/sign-up/OTP verification, the SDK automatically attaches the tenant user token (`zb_token_...`) to subsequent requests (including `zb.functions.invoke()`).
- Subscribe to session transitions with `zb.auth.onAuthStateChange((event, session) => ...)` and call the returned unsubscribe function on component unmount.

### Storage & Server-Side Image Optimization (`zb.storage`)
- `upload(path, file, { folder, filename, mimeType, optimize? })` — handle quota errors (`413`) gracefully. Pass `optimize: { maxWidth: 1920, quality: 82, format: 'webp' }` (or `optimize: true`) to compress images server-side during upload and save storage quota.
- **On-demand server-side image transformations** (no client-side resizing needed; cached on disk with `ETag` + `immutable`):
  - `getImageUrl(idOrPath, { width?, height?, scale?, dpr?, fit?: 'inside' | 'cover' | 'contain' | 'fill', quality?, format?: 'auto' | 'webp' | 'jpeg' | 'png' | 'original', download? })` — ideal for `<img src={...} />` and Flutter `Image.network(...)`. Prefer `format: 'auto'` (negotiates WebP automatically) or `'webp'`, and `fit: 'cover'` for square avatars/thumbnails.
  - `getImageSrcSet(idOrPath, [320, 640, 960, 1280], { quality: 80, format: 'auto' })` — generates responsive HTML `srcSet` strings in JS/TS.
  - `downloadImage(idOrPath, options)` — downloads the server-compressed/cropped image (`Blob` in JS/TS, `Uint8List` in Dart/Flutter).
- Other Storage methods: `list(folder?)`, `getUsage()`, `getPublicUrl(idOrPath)`, `getDownloadUrl(idOrPath)`, `download(idOrPath)`, `delete(idOrPath)`, `deleteMany(ids)`. Consult `zenbase://docs/image-optimization` for full limits and examples.

### Web Functions & Scheduled Executions (`zb.functions`)
- Invoke with typed response: `const { data, error, meta } = await zb.functions.invoke<MyResponse>('slug', payload, { headers })`.
- Never pass secrets in the client payload; read secrets server-side inside the Web Function via `context.env` (JS) or `$context->env` (PHP).
- **Async / Deferred (`scheduled_at`) & Cron API (Server-side `zb_sec_...` ONLY)**:
  - Calling `POST /api/v1/functions/{slug}/invoke` with `zb_sec_...` and `{ async: true, ... }` or `{ scheduled_at: '2026-12-31T08:00:00Z', ... }` returns HTTP `202` with an execution ID picked up by Zenbase's Node.js scheduler (`realtime/`), inspectable via `GET /api/v1/functions/{slug}/executions` and `GET /api/v1/functions/{slug}/executions/{id}`.
  - Cron schedules on functions can also be managed server-side via `PUT /api/v1/functions/{slug}/schedule` (`zb_sec_...`), or via the Dashboard (**Web Functions → Scheduled Functions**) and MCP (`configure_function_schedule`).

### SMS Push & Bulk Campaigns (`zb.sms` — Server-side `zb_sec_...` ONLY)
- **STRICT SECURITY RULE**: `zb.sms.*` endpoints (`/api/v1/sms/*`) strictly require the **secret key (`zb_sec_...`)** and an **approved custom Sender ID** on the application (plus available owner SMS credits). **NEVER** call `zb.sms.*` from a browser, React client, or Flutter mobile app — run it from a backend route/worker using `zbAdmin` or inside a Zenbase Web Function via `context.sms`.
- Methods on `zbAdmin.sms`:
  - `send({ to, message, purpose?: 'transactional' | 'marketing', sender_id?, auto_sanitize_gsm?, allow_multi_segment? })` — immediate single/small-batch transactional or marketing SMS.
  - `createCampaign({ name, message, audience, purpose, dry_run? })` — creates an asynchronous bulk SMS campaign (pass `dry_run: true` first to estimate recipients and credit cost without sending).
  - `listCampaigns({ page?, perPage? })`, `getCampaign(campaignId)`, `cancelCampaign(campaignId)`.
  - `listSuppressions()`, `addSuppression(phone, reason?)`, `removeSuppression(phone)` — manages STOP/opt-out numbers excluded automatically from marketing campaigns.

### Realtime & Sovereign Push (`zb.realtime` & `zb.push`)
- Subscribe to live NoSQL mutations with `zb.collection<T>('name').subscribe(cb)`, Presence rooms via `zb.realtime.channel('presence:<room>')`, and Broadcast rooms via `zb.realtime.channel('broadcast:<room>')` (always call `unsubscribe()` on unmount).
- Register client devices with `zb.push.registerWebPush({ serviceWorkerUrl: '/zenbase-sw.js' })` (Web/PWA) or `zb.push.registerDevice(...)` using `zb_pub_...`, subscribe to topics (`subscribeTopics`), and receive/ack messages with `startListening()`. Send notifications server-side only with the dedicated Push key (`zb_push_key_...`) or `$context->push` inside a Web Function. See the `zenbase-realtime-push` skill and `zenbase://docs/push` for complete workflows.

## 5. Verification Checklist

Before finishing an integration task:
1. Confirm no `zb_sec_` string appears in frontend source files or client env variables.
2. Confirm every SDK call handles `error !== null`.
3. Confirm TypeScript types compile (`tsc --noEmit` / project typecheck) and match live collection schemas.
4. For browser apps, remind the user to whitelist their frontend origin in the Zenbase Dashboard CORS settings.
