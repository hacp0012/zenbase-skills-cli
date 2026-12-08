---
name: zenbase-realtime-push
description: >-
    Guides AI agents when implementing Zenbase Realtime (WebSocket with automatic SSE fallback:
    DB events, Presence, Broadcast) and sovereign Zenbase Push notifications (FCM-like service
    without Google/Firebase: Web Push VAPID + Service Worker, Flutter/Dart Store & Forward,
    Topics, UnifiedPush, and backend sending via zb_push_key_). Use whenever wiring live updates,
    presence indicators, broadcast rooms, or push notifications in JS/TS, React, Next.js, Vue,
    Flutter/Dart, backend services, or Zenbase PHP Web Functions.
---

# Zenbase Realtime & Sovereign Push Notifications

Use this guide whenever building real-time features or push notifications on top of a Zenbase backend.

## 1. Strict API Key Separation (Critical Security Rule)

Zenbase separates credentials by capability — NEVER mix them:

| Context                                         | Key to Use                             | Header / Option                                                 | Allowed Operations                                                                                                         |
| :---------------------------------------------- | :------------------------------------- | :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| **Client apps** (Browser, PWA, Flutter, Mobile) | Public Key (`zb_pub_...`)              | `apiKey` in SDK (`X-Zenbase-Api-Key`)                           | Realtime token/subscriptions, Push `registerDevice` / `registerWebPush`, `subscribeTopics`, `pending`, `ack`, `unregister` |
| **External backend / worker sending Push**      | Dedicated Push Key (`zb_push_key_...`) | `X-Zenbase-Push-Key` or `Authorization: Bearer zb_push_key_...` | `POST /api/v1/push/send` **ONLY** (zero access to NoSQL DB, Storage, Auth, or Functions)                                   |
| **Trusted full-admin server / MCP**             | Secret Key (`zb_sec_...`)              | `X-Zenbase-Api-Key` / `Authorization: Bearer`                   | Full backend API; can also send Push only when `allow_secret_key_send: true`                                               |
| **Zenbase PHP Web Functions**                   | None (automatic context)               | `$context->realtime` / `$context->push`                         | Direct internal dispatch — no API key needed                                                                               |

- NEVER expose `zb_push_key_...` or `zb_sec_...` in frontend bundles, mobile binaries, or committed `.env` files.
- Always check `get_realtime_status` / `zenbase://app/overview` / `zenbase://docs/push` via MCP before coding when connected.

---

## 2. Zenbase Realtime (WebSocket + Automatic SSE Fallback)

Realtime supports 3 primitives over one multiplexed connection:

1. **Database Events (`db:<collection>`)**: emits `record.created`, `record.updated`, `record.deleted`, `collection.deleted` automatically on NoSQL mutations (raw `ZenbaseBlob` payloads are stripped to metadata `{ omitted: true }`).
2. **Presence (`presence:<room>`)**: ephemeral online members map (`join`, `leave`, `sync`).
3. **Broadcast (`broadcast:<room>`)**: low-latency ephemeral pub/sub events between clients or from server/Web Functions.

### JS / TypeScript (`@hacp0012/zenbase-sdk`)

```typescript
// 1. Live Database collection updates
const unsubscribe = zb.collection<Task>("tasks").subscribe((event) => {
    if (event.event === "record.created") {
        // append event.record (deduplicate by id)
    } else if (event.event === "record.updated") {
        // update item by event.record_id
    } else if (event.event === "record.deleted") {
        // remove item by event.record_id
    }
});

// 2. Presence room
const room = zb.realtime
    .channel("presence:doc-42")
    .onPresenceSync((members) => console.log("Online:", members))
    .track({ name: "Alice", cursor: { x: 120, y: 80 } });

// 3. Broadcast room
const chat = zb.realtime
    .channel("broadcast:room-1")
    .onBroadcast("typing", (msg) => console.log(msg.payload));
await chat.sendBroadcast("typing", { user: "Alice" });

// Always clean up on unmount!
unsubscribe();
room.unsubscribe();
chat.unsubscribe();
```

### Flutter / Dart (`zenbase_sdk`)

```dart
final sub = zb.collection('tasks').subscribe((event) {
  // event.event: 'record.created' | 'record.updated' | 'record.deleted'
});

final broadcast = zb.realtime.channel('broadcast:room-1')
  ..onBroadcast('typing', (msg) => print(msg.payload));
await broadcast.sendBroadcast('typing', {'user': 'Alice'});

// In dispose():
await sub.unsubscribe();
await broadcast.unsubscribe();
```

- If `realtimeSettings.require_auth` is `true`, ensure the tenant user is signed in (`zb.auth`) before subscribing.
- Always fetch initial state (`getAll()` / `paginate()`) and deduplicate incoming `record.created` events by `id`.

---

## 3. Sovereign Zenbase Push (Standalone & Self-Hosted)

Zenbase Push combines:

- **Live WebSocket/SSE Push** (`push:<device_token>`) when the client is connected.
- **Standard Web Push (RFC 8030 / VAPID)** via browser Service Worker when the PWA/tab is closed.
- **Store & Forward SQLite Queue (`seq` + `ttl` + `pending` + `ack`)** guaranteeing zero lost notifications while offline.
- **UnifiedPush Gateway** (`POST /api/v1/push/unifiedpush/{appId}/{deviceToken}`) for FOSS Android/Linux/Matrix/Nextcloud apps.

### A. Web / PWA Setup (Service Worker + VAPID)

1. Verify VAPID keys exist in Dashboard (**Push Notifications**) or via `zenbase://app/overview` (`push.has_vapid_keys === true`).
2. Create `public/zenbase-sw.js`:

```javascript
self.addEventListener("push", (event) => {
    const payload = event.data ? event.data.json() : {};
    const notif = payload.notification || {};
    event.waitUntil(
        self.registration.showNotification(notif.title || "Notification", {
            body: notif.body || "",
            icon: notif.icon || "/icon-192.png",
            data: {
                click_action: notif.click_action || "/",
                ...(payload.data || {}),
            },
        }),
    );
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const targetUrl = event.notification.data?.click_action || "/";
    event.waitUntil(clients.openWindow(targetUrl));
});
```

3. Register the browser device and subscribe to topics with `zb_pub_...`:

```typescript
const { data, error } = await zb.push.registerWebPush({
    serviceWorkerUrl: "/zenbase-sw.js",
    deviceName: "Chrome Desktop",
});

if (!error && data) {
    await zb.push.subscribeTopics(["announcements", "orders"]);

    // Receive live pushes while tab is open & catch up missed ones
    const stop = zb.push.startListening((message) => {
        console.log(message.notification?.title, message.data);
    });
}
```

### B. Flutter / Dart Setup (Android, iOS, Desktop)

```dart
final registered = await zb.push.registerDevice(
  platform: 'android', // or 'ws' / 'desktop'
  deviceName: 'Pixel 8',
);

if (registered.data != null) {
  await zb.push.subscribeTopics(['orders']);

  // Automatically: connects live WS/SSE, pulls pending(sinceSeq), and calls ack()
  final listener = zb.push.startListening((message) {
    // Show native notification via flutter_local_notifications
    showLocalNotification(
      title: message.notification?.title ?? 'Zenbase',
      body: message.notification?.body ?? '',
    );
  });
}
```

### C. Sending Push Notifications From Any Backend (`zb_push_key_...`)

```http
POST https://<your-zenbase-host>/api/v1/push/send
X-Zenbase-Push-Key: zb_push_key_...
Content-Type: application/json

{
  "to": { "topic": "orders" },
  "notification": {
    "title": "Order #1042 shipped",
    "body": "Your package is on the way.",
    "click_action": "/orders/1042"
  },
  "data": { "order_id": "1042", "status": "shipped" },
  "priority": "high",
  "ttl": 86400
}
```

Supported `to` selectors (provide exactly one):

- `{ "token": "zb_push_..." }` — single device
- `{ "tokens": ["zb_push_...", "..."] }` — multiple devices
- `{ "topic": "orders" }` — all devices subscribed to topic
- `{ "user_id": "<tenant_user_id>" }` — all devices of a tenant user
- `{ "all": true }` — broadcast to all registered devices of the app

### D. Sending From Zenbase PHP Web Functions

```php
<?php

return function ($event, $context) {
    /** @var \Zenbase\Context $context */

    $context->realtime->broadcast('orders', 'order.created', [
        'order_id' => $event['payload']['order_id'] ?? null,
    ]);

    $push = $context->push->sendToTopic('orders', [
        'title' => 'New Order',
        'body' => 'Order received!',
    ], [
        'order_id' => $event['payload']['order_id'] ?? null,
    ]);

    return ['status' => 200, 'data' => ['push' => $push]];
};
```

---

## 4. Diagnosing & Testing via Zenbase MCP

When connected to the `zenbase-app` MCP server:

- **Read-only diagnostics (always active when MCP is enabled)**:
    - `get_realtime_status` — verify Realtime settings, WS/SSE URLs, and live server stats.
    - `list_push_devices` — inspect registered tokens, platforms, topics, and `last_seq_acked` (Web Push encryption keys are never exposed).
    - `list_push_topics` — inspect active topics and subscriber counts.
    - `list_push_messages` — inspect Store & Forward delivery statuses (`queued`, `delivered`, `acked`, `failed`, `expired`) and `error_message`.
    - Resource `zenbase://docs/push` — complete Push API reference.
- **Live test actions (require `read_only: false` and `allow_realtime_push: true` + user confirmation)**:
    - `publish_realtime_broadcast` — send a test broadcast event to a room.
    - `send_push_notification` — dispatch a test push notification to a token, topic, user, or all devices.
