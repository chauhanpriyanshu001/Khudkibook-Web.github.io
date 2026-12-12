# Plan & Progress Tracker — Student Contribution System

**Status legend:** `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked (needs user action)

> **This file is the single source of truth for progress.** Update checkboxes as
> work completes; keep "Current status" and "Next step" fresh. Research &
 decisions: `docs/CONTRIBUTIONS-RESEARCH.md`.

---

## Current status

- **Phase:** All code phases (P0–P3) complete · P4 assets drafted
- **Status: waiting on user actions before this can go live**
  1. [!] Firebase console → upgrade project `khudkibook` to **Blaze plan** + set **$5 budget alert**
  2. [!] Firestore console → create `admins/{yourUid}` doc (any field, e.g. `role: "owner"`)
  3. [!] Deploy rules + indexes: `firebase deploy --only firestore:rules,storage,firestore:indexes`
  4. [!] Run local server (`npm start`), open `/admin/contrib.html`, log in, click
     **Rewards → Seed default catalog**
  5. [!] Seed ~25 real contributions from your own network before announcing
  6. [!] Sponsor outreach using `docs/SPONSOR-PITCH.md` (Testbook campus MOU first)
  7. Post-launch: watch the contribution funnel in GA4

---

## P0 — Foundations

- [x] Research report (`docs/CONTRIBUTIONS-RESEARCH.md`)
- [x] This plan file
- [x] `firestore.rules` — versioned rules (contributions, users, points, rewards,
      redemptions, admins, tighten contacts/feedbacks)
- [x] `storage.rules` — PDF-only, ≤20 MB, own-path writes, approved-only public read
- [x] `firestore.indexes.json` — composite index for
      `(subjectCode, status, createdAt desc)`
- [x] `firebase.json` — wire rules + indexes targets
- [!] **User:** upgrade project to Blaze plan (Firebase console → Usage and billing)
      and set a GCP budget alert at $5
- [!] **User:** create `admins/{yourUid}` doc in Firestore console (any field, e.g.
      `role: "owner"`) — required for admin gating
- [ ] Deploy rules: `firebase deploy --only firestore:rules,storage,firestore:indexes`
      (after Blaze upgrade)

## P1 — Contribute flow + moderation + points

- [x] `public/contribute.html` + `public/contrib.js` — cascading form
      (domain → branch → sem → subject from `/data/branches.json` +
      `/search-index.json`), type/year/title/description, PDF picker with
      client validation (magic bytes, ≤20 MB), rights checkbox → DMCA link
- [x] Upload pipeline — Firebase Storage `contributions/{uid}/…` with
      `{uid, status: pending}` metadata; create `contributions` doc (pending)
- [x] Rate/abuse guards — verified-email check, max 3 pending per user
      (`KBContrib.pendingCount`), daily admin approval cap 5
- [x] `public/contrib.css` — shared styles for all new pages
- [x] `public/kb-contrib-core.js` — shared core (Firebase loader, points engine,
      catalog helpers, guards)
- [x] Admin panel: login gate (Firebase Auth + `admins/{uid}` check) — new
      standalone console `admin-panel/contrib.html` + `contrib-admin.js`
      (existing panel untouched except a link button)
- [x] Admin panel: **Contributions queue** — pending list, PDF preview iframe,
      Approve / Reject with note; approved/rejected history tabs
- [x] Approve action — points transaction (`pointTransactions` + `users.points`),
      badges (`first-contribution`, `contributor-5/25`, `subject-pioneer`),
      `contributionsCount`, storage metadata → `approved` (public read)
- [x] Points engine in `kb-contrib-core.js` (shared, used by admin console)
- [x] `login.js` — `?next=` redirect support (e.g. `/login?next=/contribute`)
- [x] Smoke test — dev server serves `/contribute`, `/kb-contrib-core.js`,
      `/admin/contrib`, `/contrib.css` (all 200)

## P2 — Dashboard + rewards + nav

- [x] `public/dashboard.html` + `public/dash.js` — my contributions (status +
      rejection notes), points & badges ledger, redeem tab; redirect to login
      when logged out
- [x] `login.js` `?next=` redirect wired from both dashboard and contribute gates
- [x] `public/rewards.html` — public catalog (active + "seeking sponsor"
      placeholders) + sponsor pitch section
- [x] Redemption flow — request → admin fulfillment (fulfil w/ code or reject)
- [x] Admin panel: **Rewards** CRUD + seed-defaults + **Redemptions** tabs
- [x] Nav integration — `ru444ts.js`: "Contribute" in desktop nav; Contribute /
      Rewards / Dashboard in mobile drawer
- [x] Default rewards catalog seeded via admin console "Seed default catalog"
      button (2 active digital tiers + 4 seeking-sponsor tiers)
- [x] Smoke test — dashboard, rewards, dash.js all 200 via dev server

## P3 — Live display on subject pages

- [x] `public/contribs.js` — lazy (idle-time) Firebase load, query approved
      contributions by `subjectCode`, render "Student Contributions" cards with
      **Shared by \<name\> · \<college\>** credit + PDF download; silent no-op
      when empty; self-contained (no core dependency)
- [x] `scripts/generate.js` — template: inject
      `<div class="kb-contribs-section" data-subject-contribs="CODE">` +
      `contribs.js` script tag on every subject page
- [x] Full site rebuild (17,573 subject pages) + spot-check
      (`/computer/sem1/3300001.html` verified: div + script present)

## P4 — Launch ops (non-code mostly)

- [x] Rewards page sponsor pitch section ("Sponsor a Reward" — done in `rewards.html`)
- [x] Sponsor one-pager + target list + outreach email template → `docs/SPONSOR-PITCH.md`
- [ ] **User:** Seed ~25 real contributions from own network before announcement
- [ ] **User:** Sponsor outreach (Testbook campus MOU first, then GfG/edtech
      coupons, local print/coaching sponsors)
- [ ] Post-launch: GA4 funnel watch

## Deferred / backlog (explicitly out of scope for now)

- [ ] Firebase SDK unification/upgrade (v7 → modular v10+)
- [ ] App Check on upload path
- [ ] Batch-merge approved contributions into `site_db.json` for SEO baking
- [ ] Hardening admin-panel site_db CRUD auth (pre-existing gap)
- [ ] Auto-email on approval (needs email service)
- [ ] Hall of fame page + monthly leaderboard

---

## Change log

| Date | Change |
|---|---|
| 2026-10-20 | Research complete; decisions locked (PDF upload, live display, sponsor-first, existing auth); plan created; P0 rules/indexes written |
| 2026-10-20 | P0 dev items done: `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `firebase.json` wiring. Blaze upgrade + admin seed + rules deploy pending on user. Starting P1. |
| 2026-10-20 | P1 done: `kb-contrib-core.js` (points engine, guards), `contribute.html`/`contrib.js`/`contrib.css`, admin console `admin-panel/contrib.html`+`contrib-admin.js`, `login.js` next-redirect, smoke-tested via dev server. Starting P2. |
| 2026-10-20 | P2 done: `dashboard.html`+`dash.js`, `rewards.html` (catalog + sponsor pitch), redemption flow, admin Rewards/Redemptions tabs + seed catalog, nav links in `ru444ts.js` (desktop Contribute; drawer Contribute/Rewards/Dashboard). Starting P3. |
| 2026-10-20 | P3 done: `contribs.js` (idle-time lazy Firebase, approved-only query, "Shared by" credit), `generate.js` injection (section div + script), full rebuild of 17,573 subject pages verified. P4: `docs/SPONSOR-PITCH.md` drafted; rewards page sponsor section live. **All build phases complete — blocked on user launch actions (see Current status).** |
