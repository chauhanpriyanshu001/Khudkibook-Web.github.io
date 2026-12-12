# Research Report — Student Contribution System

Status: Research complete · Decisions locked · Plan in `docs/CONTRIBUTIONS-PLAN.md`
Date: 2026-10-20

## 1. Feature summary

Students (logged in) upload their own study material — notes, practicals, paper
solutions, previous-year papers (PDF only, **no book PDFs**) — selecting
university/domain, branch, semester, academic year and subject. Every submission
goes through **admin approval** before it becomes public. Approved material
appears **live on the relevant subject page**, credited with
**"Shared by \<name\> · \<college\>"**. Contributors earn **points + badges**,
redeemable against a **sponsor-funded rewards catalog**.

## 2. Codebase findings (technical audit)

### 2.1 Material storage today
- The site hosts **zero PDFs** (0 `.pdf` files in the repo). All 82,191 material
  records are **external URLs** compiled into static HTML at build time.
- Inventory: `paper: 45,578`, `book: 18,719`, `syllabus: 17,894`.
  Hosts: `gtu.ac.in` (44,919), GTU S3 `s3-ap-southeast-1.amazonaws.com/gtusitecirculars`
  (35,269), `drive.google.com` (1,997).
- Pipeline: `data/site_db.json` (49 MB, repo root, **not deployed**) →
  `scripts/generate.js` → one static HTML page per subject under `public/`.
- Material record schema (already used by admin panel):
  `{ label, link, type ∈ book|paper|practical|syllabus|notes, year, language }`.
- Unknown material types render in the subject page **"More Study Material"
  modal** — the natural home for student contributions.

### 2.2 Auth (dormant but usable)
- Email/password + email verification, legacy Firebase v7.14.1 namespaced CDN
  SDK: `public/login.html`/`login.js`, `signup.html`/`signup.js`,
  `verification.html`/`verification.js`, config in `public/config.js`.
- `signup.js` writes Firestore `users/{uid}` =
  `{ username, email, university, course, branch, semester, datetime }`.
- **Dormant**: no page checks login state; `login.js` requires the users doc to
  exist. No Google sign-in, no phone OTP.
- `ru444ts.js` has an `ensureFirebase()` lazy-SDK loader — reuse this pattern.

### 2.3 Admin panel
- `admin-panel/index.html` + `admin.js` (806 lines): CRUD browser over
  universities → domains → branches → semesters → subjects → materials, GTU
  crawler, AI corner. Talks to local Express `scripts/server.js` (`/api/db`,
  `/api/save`, `/api/build`) — **runs only on the private dev server; not
  deployed**; on static hosting it shows "Database Connection Failed".
- **Zero authentication** on admin.js or the Express API endpoints.

### 2.4 Firestore usage
- Live collections: `users`, `contacts` (contact.html), `feedbacks`
  (ru444ts.js footer form). Dead legacy: `feedback`, `sup.js`.
- **No `firestore.rules` / `storage.rules` in the repo** (console-only).
- Firebase Storage: **never used** (bucket `khudkibook.appspot.com` configured
  but no code touches it).

### 2.5 Integration points
- Nav: `ul.nav-links-desktop` + `div.drawer-content` mobile drawer in
  `public/ru444ts.js` (included by 13,775 pages).
- Client-side subject lists: `public/search-index.json` (17,416 entries:
  `{ name, code, branch, sem, url }`); branch/sem cascade:
  `public/data/branches.json`.
- Subject-page template: `scripts/generate.js` (bucketing logic ~lines 464–640).

## 3. Locked decisions

| Decision | Choice | Rationale |
|---|---|---|
| Submit model | **Direct PDF upload** → Firebase Storage | Best UX; free quotas suffice; admin previews PDF |
| Approval | **Admin review queue**, nothing public pre-approval | Anti-spam, copyright gate |
| Where approved material shows | **Live on subject pages** via Firestore query | Instant publish, no rebuild; free-tier reads ample |
| Auth | **Existing email/password login + verification** | Already built; verified-email required to submit |
| Rewards funding | **Sponsor-first** | Launch catalog with "seeking sponsor" placeholders; outreach before launch |
| Material types | notes, practical, paper-solution, pyq — **no books/textbook PDFs** | Copyright |
| SDK | Reuse existing legacy v7 CDN bundle for new pages | Consistency; SDK unification is separate future task |

## 4. Cost analysis

Firebase project `khudkibook` currently on **Spark (free)** plan.

| Service | Free quota | Projected usage (year 1) | Expected cost |
|---|---|---|---|
| Auth | 50,000 MAU | hundreds | $0 |
| Firestore | 1 GiB stored, 50k reads/day, 20k writes/day, 10 GiB egress/mo | ~5k reads/day, <50 MB | $0 |
| Hosting | 10 GB, 360 MB/day | unchanged | $0 |
| **Storage** | 5 GB stored, 1 GB/day downloads, 20k uploads/day (legacy `*.appspot.com` bucket) | 1,000 PDFs × ~1.5 MB ≈ 1.5 GB | $0 |
| Overflow worst case (viral month) | — | e.g. 100 GB downloads | ~$8–12 once |

**Critical platform change:** since **Feb 3, 2026**, Cloud Storage for Firebase
**requires the pay-as-you-go Blaze plan (card on file)** even to keep free-tier
usage. Free quotas still apply on Blaze. Actions: upgrade project to Blaze,
set a **GCP budget alert at $5**.

## 5. Points economy (proposed, tuned at launch)

| Action | Points |
|---|---|
| Approved notes | 100 |
| Approved practical / paper-solution | 80 |
| Approved PYQ upload | 40 |
| First-ever approved contribution to a subject | +50 |
| Anti-farm cap | max 5 approvals per user per day |

Badges (`users.badges[]`): `first-contribution`, `contributor-5`,
`senior-25`, `subject-pioneer`, `top-of-month`, `founding-100`.

## 6. Rewards & sponsorship research

Reward tiers (catalog seeded as `status: seeking-sponsor` until funded):

| Tier | Points | Candidate reward | Sourcing cost |
|---|---|---|---|
| Digital | 0–100 | Verified contributor badge, certificate of contribution, hall of fame | ₹0 |
| Study perks | 250 | Udemy course coupon, GitHub Student Pack perk, Canva Education access | ₹0 (instructors/programs issue free coupons) |
| Passes | 500–750 | **Testbook Pass** (via Skill Academy Campus Program MOU — free for colleges), GfG test series | ₹0 via MOU |
| Vouchers | 1,000+ | Amazon/Swiggy ₹100–250 e-voucher | ~face value via **Woohoo / GyFTR** corporate bulk gifting; or fully sponsor-funded |
| Merch | monthly top-3 | Sponsored tee/stickers (UniWardrobe-style brand-funded campus merch) | Sponsor-funded |

**Sponsor targets (ranked by fit):**
1. **Testbook Skill Academy Campus Program** — free campus MOU; they give free
   Testbook Passes, you give them access to GTU diploma students. Direct fit.
2. **EdTech coupon partners** — GeeksforGeeks, Testbook, InterviewBit; campus
   ambassador / coupon-bundle tie-ins (proven playbook: GFG Campus Mantri,
   Google/AI Skills House student communities issue e-vouchers for tasks).
3. **Udemy instructors** (Indian edtech) — bulk free coupon codes cost them
   nothing; high perceived value.
4. **Local sponsors** — print shops and diploma coaching classes near GTU
   colleges; logo on `/rewards.html` + "Rewards powered by X".
5. **Woohoo / GyFTR** — when budget exists, buy bulk e-vouchers (standard
   corporate gifting in India, 500+ brands).

**Pitch leverage:** GA4 (`G-Q14JJGGSPR`) traffic numbers + 17k+ indexed pages +
verified student audience; `/rewards.html` sponsor slots are the pitch asset.

## 7. Data model

Firestore:
- `contributions/{id}` — uid, displayName, college, domain, branchId, sem,
  subjectCode, subjectName, type ∈ `notes|practical|paper-solution|pyq`,
  academicYear, title, description, filePath, status ∈
  `pending|approved|rejected`, reviewNote, pointsAwarded, createdAt, reviewedAt
- `users/{uid}` — existing signup fields + points, badges[],
  contributionsCount, displayName
- `pointTransactions/{id}` — uid, delta, reason, refId, createdAt (append-only)
- `rewards/{id}` — title, description, costPoints, type ∈
  `voucher|coupon|certificate|merch|perk`, sponsorName, stock, status ∈
  `active|seeking-sponsor|retired`
- `redemptions/{id}` — uid, rewardId, status ∈ `requested|fulfilled|rejected`,
  code, fulfilledAt
- `admins/{uid}` — doc existence ⇒ admin

Storage: `contributions/{uid}/{timestamp}_{sanitizedName}.pdf`,
object metadata `{ uid, status: pending→approved }`.

Indexes: composite `(subjectCode, status, createdAt desc)` on `contributions`.

## 8. Security model

- `firestore.rules` + `storage.rules` versioned in repo, deployed via
  `firebase.json` (currently absent).
- Contribution create: `request.auth.token.email_verified && uid == auth.uid`.
- Public read: only `status == 'approved'` docs.
- Points/rewards/redemptions: owner-read, admin-write (`admins/{uid}` exists).
- Storage: PDF only, ≤20 MB, own path only; public read only when object
  metadata `status == 'approved'`.
- `contacts`/`feedbacks` tightened to create-only (currently anonymous-write).
- Abuse brakes: verified email, per-user daily approval cap, App Check on
  upload path (future), admin visual review as final gate.

## 9. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Empty directory at launch | Seed ~25 real contributions from own network before announcing (typical conversion 1–3%) |
| Spam uploads | Verified email, 20 MB/PDF-only rules, caps, admin review |
| Copyright strikes | Own-work checkbox → existing `dmca.html` takedown path; book type excluded |
| Storage bill surprise | Blaze budget alert $5; size caps; App Check later |
| Admin panel still unauthenticated for site_db CRUD | Out of scope here; contributions moderation is Firestore-gated regardless. Separate hardening task |
