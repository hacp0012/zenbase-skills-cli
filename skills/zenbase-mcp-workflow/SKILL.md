---
name: zenbase-mcp-workflow
description: >-
  Guides AI agents when inspecting or managing a Zenbase application through the
  zenbase-app MCP server (POST /mcp). Use whenever calling Zenbase MCP tools, reading
  zenbase:// resources, managing NoSQL collections, records, tenant users, storage files,
  or Web Functions via MCP. Enforces discovery-first steps, permission awareness, and
  confirmation before destructive actions.
---

# Zenbase MCP Operational Workflow

Follow this runbook whenever interacting with a Zenbase application through its MCP server (`zenbase-app`).

## 1. Always Start With Discovery

Before proposing schema changes, queries, or code generation:
1. Call `get_app_info` (or read `zenbase://app/overview`) to learn the app name, active MCP permissions (`read_only`, `allow_functions`, `allow_auth_management`, `allow_storage_write`, `allow_realtime_push`), CORS origins, storage usage, Realtime/Push status, and configured `.env` key **names**.
2. Call `list_collections` to see existing collections and document counts.
3. For any target collection, call `get_collection_schema` (or read `zenbase://collections/{collection}/schema`) before inserting or updating records so payloads satisfy validation rules.

## 2. Respect Granular MCP Permissions

The Zenbase MCP server dynamically hides and blocks tools according to the app's `settings.mcp` flags:
- **Read-only (`read_only: true`)**: Only the 15 inspection tools are available (`get_app_info`, `list_collections`, `get_collection_schema`, `get_collection_rules`, `query_records`, `get_record`, `list_tenant_users`, `list_storage_files`, `get_image_transform_url`, `list_functions`, `get_function_code`, `get_realtime_status`, `list_push_devices`, `list_push_topics`, `list_push_messages`).
- **Database writes (`read_only: false`)**: Adds `create_collection`, `update_collection_schema`, `update_collection_rules`, `delete_collection`, `create_record`, `update_record`, `delete_record`.
- **Auth management (`allow_auth_management: true`)**: Adds `create_tenant_user` (supports both `auth_method: "password"` and phone-based `auth_method: "otp_sms"`), `manage_tenant_user`.
- **CRITICAL Auth vs NoSQL Rule**: NEVER create or seed end-user authentication accounts (especially with passwords or phone OTP identities) in a NoSQL collection like `users`, `accounts`, or `auth_users` using `create_record` — those records live in the NoSQL `records` table, will **NOT** appear in the Zenbase Auth dashboard (`auth_users`), and break `zb.auth`, RLS (`auth.uid`), and Web Function `context.auth`. Always create Auth accounts via `create_tenant_user` (pass `auth_method: "password"` with `email` + `password`, or `auth_method: "otp_sms"` with E.164 `phone`; ask the user to enable `allow_auth_management` if absent) or `/api/v1/auth/*`, and store only extra profile metadata (never passwords) in a `profiles` collection keyed by `user_id`. Note that `list_tenant_users` supports filtering by `auth_method` (`password`, `otp`, `otp_sms`) and searching by `email`, `phone`, or `name`.
- **Storage writes (`allow_storage_write: true`)**: Adds `delete_storage_file`.
- **Functions management (`allow_functions: true`)**: Adds `upsert_function`, `configure_function_schedule` (create/update/pause/resume/remove Cron schedules without resending code), `invoke_function`.
- **Realtime & Push actions (`allow_realtime_push: true`)**: Adds `publish_realtime_broadcast`, `send_push_notification`.

If a required write tool is absent from `tools/list`, do NOT attempt workarounds — tell the user which permission toggle to enable in the Zenbase Dashboard (**Serveur MCP (IA)**).

## 3. Safe Querying Practices

- Prefer `query_records` with `count_only: true` or small `limit` / pagination (`page`, `per_page`) when exploring unfamiliar collections.
- Check existing record structure before calling `update_record`. Keep `replace: false` (partial merge) unless the user explicitly wants full document replacement.

## 4. Confirmation Gate Before Destructive Actions

ALWAYS summarize the exact target (collection, record ID, user email/phone/ID, file path/ID, function name, broadcast channel, or push target audience) and obtain explicit user confirmation before invoking:
- `delete_collection` (permanently deletes the collection and ALL its documents)
- `delete_record`
- `manage_tenant_user` (especially `block` or `delete`)
- `delete_storage_file`
- `upsert_function` (overwrites live production function code)
- `configure_function_schedule` (activates, modifies, pauses, or removes an automated Cron schedule on a live function)
- `invoke_function` (when the function mutates data or triggers external effects)
- `publish_realtime_broadcast` (broadcasts a live event to connected clients)
- `send_push_notification` (dispatches real push notifications to user devices — especially `topic` or `all: true`)

## 5. Secret Hygiene

- MCP tools intentionally redact `secret_key`, `push_key`, `vapid_private_key`, Web Push subscription keys (`p256dh`/`auth`), `.env` values, `password_hash`, `otp_code`, and `access_token`.
- NEVER ask the user to paste `zb_sec_...` or `zb_push_key_...` into committed repository files or frontend code.
- If `POST /mcp` returns `403 Forbidden`, check: (1) `zb_sec_...` is used instead of `zb_pub_...`, (2) MCP is enabled on the target app, (3) owner account is not suspended/expired, and (4) the client's `Origin` header is allowed.

## 6. Leverage Built-In MCP Resources & Prompts

- `zenbase://app/overview` — consolidated snapshot of the app (including Realtime & Push status)
- `zenbase://app/security` — consolidated security posture (CORS, schemas, MCP, Realtime, Push)
- `zenbase://collections/{collection}/schema` — single collection schema
- `zenbase://docs/function-js-stubs` — authoritative JavaScript/TypeScript definitions (`zenbase-functions.d.ts`) — **JavaScript (`runtime: "js"`) is the default language for all new Web Functions**
- `zenbase://docs/function-stubs` — authoritative PHP stubs (`zenbase-stubs.php`) when explicitly working with PHP Web Functions (`runtime: "php"`)
- `zenbase://docs/sdk-js` & `zenbase://docs/sdk-reference` — `@hacp0012/zenbase-sdk` reference
- `zenbase://docs/push` — complete sovereign Zenbase Push documentation
- `zenbase://docs/database-rules` — complete Database Security Rules (RLS) syntax, presets & SQLite JSON1 pushdown reference
- `zenbase://docs/image-optimization` — server-side Image Optimization & Transformations guide (URL params `w`/`h`/`scale`/`fit`/`q`/`format`, cache, upload-time `optimize`, JS/TS & Flutter SDK helpers)
- Prompts: `generate-sdk-types`, `build-web-function`, `design-security-rules`, `setup-auth-flow` (`password`, `otp`, `otp_sms`, `both`, `all`), `setup-realtime-feature`, `setup-push-notifications`, `audit-app-security`
