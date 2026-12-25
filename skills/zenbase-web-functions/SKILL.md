---
name: zenbase-web-functions
description: >-
  Guides AI agents when authoring, debugging, scheduling (Cron), deploying, or testing Zenbase
  Serverless Web Functions (Edge Functions & Scheduled Functions) in JavaScript (Node.js
  worker_threads, recommended) or PHP 8.5. Use when creating or editing JS or PHP functions for a
  Zenbase app, using event (payload, headers, _schedule) or context (database, storage, auth, env,
  mail, http, realtime, push, sms), configuring Cron schedules, resolving sandbox violations or
  timeouts, or using Zenbase MCP tools (get_function_code, upsert_function,
  configure_function_schedule, invoke_function).
---

# Zenbase Serverless Web Functions (JavaScript & PHP)

Zenbase supports **two runtimes** for Serverless Web Functions:
- **`js` (JavaScript · Node.js `worker_threads` — Default & Recommended)**: modern `async/await` syntax, isolated V8 worker thread with hard `worker.terminate()` timeout and micro-batched `Promise.all` RPC bridge to Laravel's `ZenbaseFunctionContext`.
- **`php` (PHP 8.5)**: synchronous closure executed in-process inside Laravel's PHP sandbox.

> **Default Runtime Rule:** Always create new Web Functions in **JavaScript (`runtime: "js"`)** by default unless the user explicitly asks for PHP (`runtime: "php"`). When calling `upsert_function` via MCP for a new function, explicitly pass `runtime: "js"`.

Follow these rules whenever writing, updating, or testing Zenbase Web Functions.

## 1. Mandatory First Steps (When MCP Is Connected)

1. Read the official stubs resource matching your target runtime:
   - JavaScript (`runtime: "js"`): `zenbase://docs/function-js-stubs` (`zenbase-functions.d.ts`)
   - PHP (`runtime: "php"`): `zenbase://docs/function-stubs` (`zenbase-stubs.php`)
2. Call `list_functions` and (if updating) `get_function_code` to inspect the function's `runtime`, existing code, env key names, and recent execution logs.
3. Call `list_collections` / `get_collection_schema` for any collection the function will read or write.

## 2. JavaScript Runtime (`runtime: "js"` — Recommended)

### Strict Syntax Rules
- **Export exactly one default handler**: `export default async function (event, context) { ... }` or arrow function `export default async (event, context) => { ... }`.
- **No `import` statements and no named `export`s**. Helper `const` / `function` declarations inside the file are allowed.
- **All I/O services on `context` are async (`Promise`)**: always `await` calls on `context.database`, `context.storage`, `context.mail`, `context.http`, `context.realtime`, `context.push`, `context.sms`, and the password-reset methods on `context.auth` (`forgotPassword`, `generatePasswordReset`, `verifyPasswordReset`, `resetPassword`). `context.env` and the read-only session helpers on `context.auth` (`check()`, `user()`, `id()`, `email()`) are synchronous (0 RPC overhead).
- **Use `Promise.all([...])`** for independent async calls — the worker automatically micro-batches concurrent calls into a single RPC round-trip.
- **Function slug**: unique per app, max 64 chars, matches `^[a-zA-Z0-9_-]+$`.

```javascript
/**
 * @param {ZenbaseEvent} event
 * @param {ZenbaseContext} context
 */
export default async function (event, context) {
    if (!context.auth.check()) {
        return {
            status: 401,
            data: { message: 'Authentication required.' },
        };
    }

    const name = String(event.payload?.name ?? '').trim();
    if (!name) {
        return {
            status: 422,
            data: { message: 'The name field is required.' },
        };
    }

    const [record, collections] = await Promise.all([
        context.database.collection('items').create({
            name,
            owner_id: context.auth.id(),
        }),
        context.database.listCollections(),
    ]);

    await context.realtime.broadcast('items', 'created', { id: record.id, name });

    return {
        status: 201,
        data: { item: record, collections_count: collections.length },
    };
}
```

### JavaScript Sandbox Restrictions & Limits
- Static analysis + `vm.createContext` (`codeGeneration: { strings: false, wasm: false }`) + `env: {}` + `resourceLimits` block:
  - `import`, `require()`, `process`, `child_process`, `worker_threads`, `globalThis`, `global`, `__dirname`, `__filename`
  - `eval()`, `Function()`, `constructor.constructor`, `Reflect.construct()`, `WebAssembly`
  - Native `fetch` and `Buffer` are NOT exposed — always use `await context.http` (anti-SSRF) and `await context.storage`.
- Hard limits: **128 KB** max source size, **5s** default execution timeout (enforced via `worker.terminate()`), **64 MB** worker heap limit, max **25** RPC rounds per invocation, **16 KB** captured `console.*` stdout.

## 3. PHP Runtime (`runtime: "php"`)

### Strict Syntax Rules (Critical Pitfalls)
- **Start immediately with `return function ($event, $context)`** (an optional leading `<?php` tag is stripped automatically).
- **NO `use` statements, NO `namespace`, and NO PHPDoc block before `return`** — the compiler requires the script to begin directly with `return`.
- **NO native PHP type-hint `\Zenbase\Context` in the closure signature** — `\Zenbase\Context` exists only in local IDE stubs (`zenbase-stubs.php`). Put `/** @var \Zenbase\Context $context */` **inside** the closure body instead.

```php
<?php

return function ($event, $context) {
    /** @var \Zenbase\Context $context */

    if (! $context->auth->check()) {
        return [
            'status' => 401,
            'data' => ['message' => 'Authentication required.'],
        ];
    }

    $name = trim((string) ($event['payload']['name'] ?? ''));
    if ($name === '') {
        return [
            'status' => 422,
            'data' => ['message' => 'The name field is required.'],
        ];
    }

    $record = $context->database->collection('items')->create([
        'name' => $name,
        'owner_id' => $context->auth->id(),
    ]);

    return [
        'status' => 201,
        'data' => ['item' => $record],
    ];
};
```

### PHP Sandbox Restrictions
Static lexical analysis (`token_get_all`) blocks:
- **Backtick operator** (`` `...` ``)
- **Language constructs**: `eval`, `include`, `include_once`, `require`, `require_once`, `exit`, `die`
- **Process / shell**: `exec`, `shell_exec`, `system`, `passthru`, `proc_open`, `popen`, `pcntl_*`, `posix_*`
- **Dynamic evaluation**: `assert`, `create_function`, `dl`
- **Server filesystem**: `file_get_contents`, `file_put_contents`, `fopen`, `fwrite`, `unlink`, `rmdir`, `mkdir`, `chmod`, `chown`, `symlink`, `link`
- **Raw sockets / cURL**: `fsockopen`, `pfsockopen`, `stream_socket_client`, `stream_socket_server`, `curl_exec`, `curl_multi_exec`
- **Server env / config**: `phpinfo`, `getenv`, `putenv`, `ini_set`, `ini_alter`, `apache_setenv`

## 4. Shared Runtime API Reference (`event` & `context`)

Both runtimes expose the same underlying `ZenbaseFunctionContext` capabilities (synchronous in PHP, `await`-ed Promises in JS except `env` and `auth`):

### `event`
- `event.payload` / `$event['payload']`: incoming JSON body / request params (or the configured `schedule_payload` for Scheduled Functions). Prefer `payload` over top-level keys to avoid collisions with `'payload'`, `'headers'`, and `'_schedule'`.
- `event.headers` / `$event['headers']`: HTTP headers. Via `/api/v1`, header names are lowercase and values are string arrays (`event.headers['x-signature']?.[0] ?? ''`). Scheduled / async runs include `X-Zenbase-Trigger` (`schedule`, `manual`, or `async`) and `X-Zenbase-Execution-Id`.
- `event._schedule` / `$event['_schedule']` *(present only on scheduled / async executions)*: `{ execution_id, function_id, function_name, trigger, cron, timezone, scheduled_at }`. Use it to detect scheduled runs (note: `context.auth.check()` is `false` on Cron runs — do not require a tenant user session inside a Scheduled Function).

### `context`
- **`database`**:
  - `collection(name)` -> `where(field, op, val)` (or 2-arg `where(field, val)`), `orderBy(field, dir)`, `limit(n)` (max `1000`), `offset(n)`, `get()` / `select()`, `find(id)`, `create(data)`, `update(id, partial)`, `delete(id)`.
  - `listCollections()`.
- **`storage`**:
  - `upload(path, contents, mimeType = 'text/plain')` (alias `put()`), `list(folder = null)`, `delete(fileIdOrPath)`, `getImageUrl(fileIdOrPath, { width?, height?, scale?, dpr?, fit?, quality?, format?, download? })`.
- **`auth`**:
  - Session readers (sync in both runtimes, 0 RPC): `check()`, `user()`, `id()`, `email()`.
  - Password recovery (async `Promise` in JS, sync in PHP; max **5 reset requests/invocation**, 15-min TTL, 5 max verification attempts, CORS-checked `redirectUrl` / `redirect_url`):
    - `forgotPassword(email, { redirectUrl? })` — sends the default Zenbase password reset email (6-digit code + optional clickable link) and returns a neutral anti-enumeration `{ sent: true, expires_in_minutes }`.
    - `generatePasswordReset(email, { redirectUrl? })` — generates `{ generated, email, code, token, reset_url, expires_at, expires_in_minutes }` **without sending the default email**, enabling custom-branded emails via `context.mail` or SMS/WhatsApp delivery via `context.http` (remember to return a neutral response to callers to prevent account enumeration).
    - `verifyPasswordReset({ email?, code?, token? })` — pre-validates a code or link token without consuming it.
    - `resetPassword({ email?, code?, token?, newPassword, signIn = true })` (PHP also accepts `new_password` / `sign_in`) — consumes the code/token, updates the bcrypt password hash, revokes previous sessions, and returns `{ reset: true, user, token }`.
- **`env`** (sync in both runtimes):
  - Read-only map merging app-level secrets and function-level overrides (function-level wins). Always handle missing keys gracefully (`context.env.KEY ?? ''` / `$context->env['KEY'] ?? ''`).
- **`mail`**:
  - `send(options)` (immediate) and `queue(options)` (async — recommended for slow SMTP).
  - Required: `to` (`string|string[]`), `subject` (max `200` chars), and `html` and/or `text` (max `100 KB`). Optional: `cc`, `bcc`, `reply_to`, `from_name`.
  - Default safeguards: max **5 emails/invocation**, max **10 recipients/email**, **30 emails/min** per app, CR/LF header-injection rejection.
- **`http`** (outbound HTTPS client with strict anti-SSRF):
  - Fluent modifiers: `withHeaders(headers)`, `withToken(token, type = 'Bearer')`, `timeout(seconds)` (clamped `1`–`4`s, default `3`s).
  - Methods: `get(url, query)`, `post(url, data)`, `put(url, data)`, `patch(url, data)`, `delete(url, data)`, `request(method, url, options)`.
  - Returns `{ status, ok, body, json, headers }` (`body` truncated at **512 KB**).
  - Anti-SSRF: **HTTPS only on port 443**, blocks `localhost` / private / metadata IPs (including DNS resolution), redirects disabled, default max **5 requests/invocation**.
- **`realtime`**:
  - `broadcast(channel, event, payload = {})` — publishes an ephemeral Broadcast event to `broadcast:<channel>` (respects `realtime.enabled` & `allow_broadcast`).
- **`push`**:
  - `send(options)`, `sendToToken(token, title, body, data = {})`, `sendToTopic(topic, title, body, data = {})`, `sendToUser(userId, title, body, data = {})`. Dispatches internally without needing `zb_push_key_...`.
- **`sms`** (transactional SMS Push & bulk campaigns via Dream Digital — requires an **approved custom Sender ID** on the app and available owner SMS credits; automatically enforces STOP/opt-out suppressions and rate limits):
  - `send(options)` — flexible send supporting `{ to, message, purpose?: 'transactional' | 'marketing', sender_id?, auto_sanitize_gsm?, allow_multi_segment? }`.
  - `sendToPhone(phone, message, options = {})` — send directly to a phone number (normalized with the app's default country code if needed).
  - `sendToUser(userId, message, options = {})` — send to a native tenant user (`auth_users.id`) who has a phone number.
  - `campaign(options)` — enqueue an asynchronous bulk SMS campaign (`SendSmsCampaignJob`, supports `{ name, message, audience, purpose, dry_run }`).
  - Default safeguards inside functions: max **10 SMS sends/invocation** (`ZENBASE_SMS_FN_MAX_SENDS_PER_INVOCATION`), max **30 SMS/min** per app (`ZENBASE_SMS_FN_MAX_PER_MINUTE`). Always handle insufficient-credit or unapproved-Sender-ID errors gracefully.

### Return Value & Logging
- Return `{ status: <100..599>, data: <mixed> }` (JS) or `['status' => <100..599>, 'data' => <mixed>]` (PHP) to control the HTTP status code. Any other return value defaults to HTTP `200` wrapped in `data`.
- `console.log`/`warn`/`error` (JS) and `echo`/`print` (PHP) are captured into the execution log (`output` field, last 50 runs kept) without corrupting the JSON response.

## 5. Scheduled Functions (Cron & Async)

Any Web Function (JS or PHP) can run automatically on a **5-field Cron schedule** driven by Zenbase's Node.js scheduler (`realtime/` sidecar) with timezone support, anti-overlap locking, per-app concurrency limits, and a circuit breaker (auto-pauses after consecutive failures).

- **Create/update with schedule**: `upsert_function` accepts optional `schedule_cron` (5 fields, e.g. `"0 8 * * *"`, `"*/15 * * * *"`), `schedule_timezone` (IANA, e.g. `"Africa/Kinshasa"`, `"Europe/Paris"`, default `"UTC"`), `schedule_enabled`, `schedule_payload`, and `schedule_prevent_overlap` (default `true`).
- **Modify schedule without touching code**: ALWAYS prefer the dedicated MCP tool **`configure_function_schedule`** to add, update, pause (`schedule_enabled: false`), resume (`schedule_enabled: true`), or remove (`remove_schedule: true`) a Cron schedule on an existing function — it avoids resending source code, enforces per-user/platform minimum Cron intervals & quotas, and returns the next 5 scheduled run timestamps (`next_runs_preview`).
- **Writing Cron-safe functions**:
  - Do NOT gate Scheduled Functions behind `context.auth.check()` (Cron jobs run as system tasks with no tenant user token).
  - Keep operations idempotent and well within the execution timeout (batch/chunk large updates across runs).
  - If the function combines Cron + `context.sms` or `context.mail`, guard against duplicate notifications by recording a processed flag/timestamp in NoSQL (`context.database`).

## 6. Deploy & Verification Workflow

1. Validate inputs, auth checks (skip auth check for Cron-triggered tasks or branch on `Boolean(event._schedule)`), and missing env keys inside the function.
2. Deploy with `upsert_function` passing `runtime: "js"` (recommended) or `runtime: "php"` (requires MCP `read_only: false` and `allow_functions: true`), or import a `.js` / `.php` file in the Dashboard.
3. To configure or pause/resume a Cron schedule on an existing function, use `configure_function_schedule` (ask for user confirmation first).
4. Ask for user confirmation before invoking functions with side effects, then test using `invoke_function` with a representative payload (plus an invalid-input payload to verify `4xx` handling).
5. Inspect execution output and duration (`meta.duration_ms`) — confirm it finishes well under the 5-second timeout and leaves no unintended test records.
