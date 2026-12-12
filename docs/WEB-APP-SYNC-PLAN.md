# Web + Flutter App Sync Plan (Secure Catalogue Access)

**Status:** Draft  
**Last Updated:** 2026-10-21  
**Owner:** Khudkibook  
**Goal:** Keep website + official Flutter app in sync while preventing public scraping of catalogue JSON files.

---

## 1) Problem Statement
Currently these files are publicly fetchable:
- `public/search-index.json` (~large)
- `public/data/branches.json`
- `public/data/gtu_notices.json`
- `public/data/ai_books.json`

We want:
- Website on `khudkibook.in` to load them with no extra login friction
- Official Flutter app to load them (logged in or anonymous allowed only via app auth/app check)
- Block direct access via curl/Postman/random scripts
- Keep Firestore (users, auth, dashboard, contributions, bookmarks) as-is

---

## 2) Architecture (Recommended)

Use **Cloudflare Workers + R2** in front of catalogue JSON.

```
[Flutter App] --(Firebase ID Token + App Check)--> [Cloudflare Worker] --(read)--> [R2: khudkibook-data-private]
[Web Browser] --(Origin/Referer khudkibook.in)----> [Cloudflare Worker] --(read)--> [R2: khudkibook-data-private]
[Others / curl] -------------------------------> [Cloudflare Worker] --(403)--->
```

Notes:
- Website stays seamless (origin check)
- App uses Firebase Auth token + Firebase App Check
- Keep generating JSON via existing `scripts/` and upload to R2
- Firestore remains source of truth for user-specific data

---

## 3) Prerequisites

- [ ] Cloudflare account with `khudkibook.in` already proxied (done as per conversation)
- [ ] Cloudflare R2 enabled
- [ ] Firebase project `khudkibook` access
- [ ] Enable **Firebase App Check** (Web + Android + iOS)
- [ ] Have Firebase Admin SDK/service account (for verifying tokens in Worker) OR use `firebase-auth-cloudflare-workers` style verification

---

## 4) Implementation Plan

### Phase 1: Prep (Day 1)
- [ ] Inventory all catalogue JSON paths used by web/app
- [ ] Create `wrangler.toml` / Worker project structure (local)
- [ ] Decide app token policy: allow anonymous Firebase users or require signed-in? (suggest allow if app check valid)
- [ ] Plan route: `https://data.khudkibook.in/*` OR `https://khudkibook.in/api/catalogue/*`

### Phase 2: Move data to R2 (Day 1)
- [ ] Create R2 bucket: `khudkibook-data-private`
- [ ] Upload current JSON with keys:
  - `catalogue/search-index.json`
  - `catalogue/branches.json`
  - `catalogue/gtu_notices.json`
  - `catalogue/ai_books.json`
- [ ] Add `catalogue/manifest.json` with versions/hashes/timestamps
- [ ] Write upload script: `scripts/sync_catalogue_to_r2.js` (use `@aws-sdk/client-s3` with R2 endpoint)

### Phase 3: Cloudflare Worker (Day 1-2)
- [ ] Create Worker: `workers/catalogue-gate/`
- [ ] Logic:
  - CORS preflight handling
  - Allow if Origin/Referer matches `https://khudkibook.in` and no bad UA
  - Else require `Authorization: Bearer <Firebase ID Token>` and verify
  - Also require/validate `X-Firebase-AppCheck` token (stronger)
  - Stream object from R2 if allowed else 403
  - Add caching headers (`Cache-Control`, `ETag`)
- [ ] Bind R2 bucket and env vars (FIREBASE_PROJECT_ID, etc.)
- [ ] Deploy to `data.khudkibook.in` or route

### Phase 4: Update Web (Day 2)
- [ ] Update `public/kb-contrib-core.js` to fetch from gated URL
- [ ] Update any other direct fetches of those JSON files
- [ ] Ensure ru444ts/kb-dash still work
- [ ] Test in browser

### Phase 5: Update Flutter App (Day 2-3)
- [ ] Get Firebase ID token: `FirebaseAuth.instance.currentUser?.getIdToken()`
- [ ] Get App Check token: `FirebaseAppCheck.instance.getToken()`
- [ ] Add headers to Dio/http
- [ ] Implement caching + manifest version check
- [ ] Handle 401/403 gracefully
- [ ] Test on device

### Phase 6: Lockdown & Verify (Day 3)
- [ ] Block/stop serving old public paths or keep but not used
- [ ] Test direct curl -> 403
- [ ] Test web -> 200
- [ ] Test app with valid tokens -> 200
- [ ] Monitor Cloudflare logs
- [ ] Document keys/rotation

---

## 5) Files to Create/Modify

| File | Action | Notes |
|---|---|---|
| `workers/catalogue-gate/wrangler.toml` | Create | R2 binding + routes |
| `workers/catalogue-gate/src/index.js` | Create | Gate logic |
| `scripts/sync_catalogue_to_r2.js` | Create | Upload from local to R2 |
| `public/kb-contrib-core.js` | Modify | Point to gated endpoint |
| `docs/WEB-APP-SYNC-PLAN.md` | Create | This plan |
| `firebase.json` | Maybe modify | If routing through same domain |

---

## 6) Security Checklist
- [ ] No secrets in client (use tokens)
- [ ] App Check enforced for non-origin requests
- [ ] Origin check for browser
- [ ] CORS locked to `https://khudkibook.in`
- [ ] Rate limiting on Worker (optional but good)
- [ ] Old JSON paths removed or blocked
- [ ] Firestore rules unchanged and correct

---

## 7) Quick Notes
- Catalogue is read-only -> perfect for CDN/R2 caching
- User data must stay in Firestore
- Don't rely on obfuscation, rely on auth/app check + origin
- Keep web experience unchanged
