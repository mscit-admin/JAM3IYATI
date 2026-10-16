# Live Audio/Video Broadcasting — Specification & Handoff

> Status: **DESIGNED + INTEGRATION CODE WRITTEN, NOT TESTED** (no SFU server is available in the development environment). Live *data* synchronisation of the draw is separate, implemented and tested.

## 1. Two independent channels

| | Live draw data | Live video |
|---|---|---|
| Purpose | authoritative participants, countdown, results | let members see/hear the administrator during the draw |
| Transport | Socket.IO over WSS to the backend | WebRTC media via an SFU (LiveKit) |
| Authority | backend database — results are already persisted before any reveal | none: video is informational only |
| Failure impact | clients re-fetch state; no result can be lost | draw continues normally without video |
| Status | IMPLEMENTED, TESTED | NOT TESTED |

The draw outcome must never be inferred from the video. The UI always shows results from the data channel.

## 2. Architecture

```mermaid
sequenceDiagram
  participant Admin as Admin phone (publisher)
  participant M as Member phones (subscribers)
  participant BE as Jam3iyati backend
  participant SFU as LiveKit SFU
  Admin->>BE: POST /associations/:id/draws/:sid/live-token
  BE->>BE: requireMembership(admin) → canPublish = true
  BE-->>Admin: {url, token(room=draw-<sid>, canPublish)}
  Admin->>SFU: connect + publish camera & mic (simulcast)
  M->>BE: POST live-token
  BE->>BE: requireMembership(member) → canPublish = false
  BE-->>M: {url, token(room=draw-<sid>, subscribe only)}
  M->>SFU: connect + subscribe
  SFU-->>M: adaptive video/audio
```

* **SFU choice**: LiveKit (open source, self-hostable, mobile-browser support, simulcast/adaptive stream, TURN built in). Any SFU with JWT room grants (e.g. mediasoup with a custom signalling layer) can replace it by changing `modules/live.ts`.
* **Room naming**: `draw-<sessionId>`; tokens are short-lived (2 h) and room-scoped.
* **Permissions**: only the association administrator receives `canPublish`; members get `canSubscribe` only; `canPublishData` is disabled for everyone (no chat channel that could be confused with results).
* **Token minting** is implemented in `backend/src/modules/live.ts` (`mintLiveKitToken`, HS256 JWT with LiveKit `video` grant claims). Every token issuance is audited.

## 3. Configuration

```
LIVEKIT_URL=wss://live.example.ly
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
```

Without these, `POST …/live-token` returns `503 LIVE_VIDEO_NOT_CONFIGURED` and the UI shows a calm notice that video is not enabled.

### Self-hosting LiveKit (handoff)

1. Deploy `livekit/livekit-server` on a host with a public IP; open TCP 7880/7881 and UDP 50000–60000 (or enable TURN/TLS on 443 for restrictive mobile networks).
2. Generate an API key/secret pair (`livekit-server generate-keys`), put them in the backend environment.
3. Put LiveKit behind TLS (`wss://`). Add its origin to the frontend CSP `connect-src` if a CSP is added at the edge.
4. Capacity guide: one 720p simulcast publisher → ~1.5–2.5 Mbps uplink for the admin; each subscriber 0.3–1.5 Mbps depending on layer. A single 4-vCPU node comfortably serves a few hundred viewers.

## 4. Client integration contract

1. On the live draw page, call `GET /api/live/config`; if `enabled` is false, hide the video panel's connect button.
2. Call `POST /api/associations/:id/draws/:sid/live-token`.
3. `import('livekit-client')` dynamically; `room.connect(url, token)`.
4. Admin: `room.localParticipant.enableCameraAndMicrophone()` behind an explicit "ابدأ البث" button (browsers require a user gesture and permissions; Caddy's `Permissions-Policy` allows camera/microphone for the same origin).
5. Members: attach the first remote video/audio track; start muted with a "تشغيل الصوت" button (mobile autoplay policies).
6. Disconnect on page leave. Reconnection is handled by livekit-client.

## 5. Test plan to execute once an SFU exists

| # | Test | Expected |
|---|---|---|
| V1 | Admin requests token | `canPublish: true`, room `draw-<sid>` |
| V2 | Member requests token | `canPublish: false`; publishing attempt rejected by SFU |
| V3 | Non-member requests token | 404 |
| V4 | Admin on 4G Android publishes; 20 members on iPhone/Android subscribe | video within 3 s; audio after unmute |
| V5 | Kill admin network for 10 s | viewers see "reconnecting"; draw data unaffected |
| V6 | Run a draw with video | results appear identically for viewers with and without video |
| V7 | Token expiry | after 2 h new connections refused |
