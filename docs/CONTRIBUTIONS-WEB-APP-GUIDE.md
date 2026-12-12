# Contribution System — Web + App Guide

This document is written for implementing the **Student Contribution System** in the **mobile app** (and keeping only the contribution upload flow minimal on web, or redirecting to app).

## Goal
Allow students to upload GTU study material (Notes, Practicals, PYQs, Paper Solutions) as PDF. Approved contributions earn points/badges and appear on subject pages. Redemptions for rewards are handled via the system.

## User Flow (App)
1. **Sign in/Sign up** (Firebase Auth) — Google/Email. Must have verified email for upload.
2. **Upload**: Select branch → semester → subject (from catalog), choose type (notes/practical/pyq/paper-solution), add title/year/description, pick PDF (max 20MB), accept rights/DMCA, submit.
3. **Track**: "My Contributions" shows pending/approved/rejected with rejection notes.
4. **Earn**: On approval get points + possible badges (first contribution, 5+, 25+, subject pioneer).
5. **Redeem**: Browse rewards, request redemption (if enough points). Track status (requested/fulfilled/rejected).
6. **Profile**: Points, badges, contribution count.

## Firebase Schema
Collections:
- `users/{uid}`: `displayName`, `email`, `username`, `college`, `branch`, `semester`, `points`, `contributionsCount`, `badges[]`, `createdAt`, `lastLoginAt`
- `contributions/{id}`: `uid`, `displayName`, `email`, `college`, `subjectCode`, `subjectName`, `branch`, `sem`, `type`, `title`, `year`, `description`, `filePath`, `fileName`, `fileSize`, `storagePath`, `status` ('pending'|'approved'|'rejected'), `submittedAt`, `reviewedAt`, `reviewedBy`, `rejectionNote`, `pointsAwarded`, `downloadUrl`
- `pointTransactions/{id}`: `uid`, `type` ('earned'|'redeemed'|'adjust'), `amount`, `reason`, `refId`, `adminId`, `createdAt`
- `rewards/{id}`: `title`, `description`, `type` ('digital'|'sponsor',# PR Title
Start of conversation

User: What did we do so far?

I need to answer concisely what was done. The user expects a summary of the conversation/work done. Looking at the history - it's a long conversation about a website project (Khudkibook). The assistant had previously summarized it. But I need to give the answer now.

Let me recap: we've been working on a website, added GTU paper links/modals, added logout for logged-in users, fixed dashboard loading issues, etc. But the user says "What did we do so far?" - I need to provide a concise summary.

But the assistant is in a new turn. I need to answer. Looking at the conversation flow, the user wants to know what was done. I should give a brief summary based on what I know from context or previous messages.

Actually wait - I see the full conversation history above. The first message from assistant gave a detailed summary. But the user is asking again "What did we do so far?" as the current message. I need to respond.

But I don't have access to tools now? The user just sent a message. I need to answer directly.

Let me provide a concise summary based on the history I see.

Summary:
- Fixed GTU paper links/modals for Ceramic Technology (added papers for 3365201, 4365202, 4365203, 4365204), regenerated site
- Added desktop logout dropdown to navbar, Firebase logout + session cleanup
- Fixed dashboard loading issues (guards, fallbacks, skeleton loaders, script ordering, cache busting)
- Renamed dashboard tabs, improved resilience when Firebase/static data loads slowly
- Later simplified to contribution-focused flow for web/app

But the user wants a short answer. Let me be concise.

We fixed GTU paper links for Ceramic Technology subjects, added desktop logout to the navbar, fixed dashboard loading/reliability issues (guards, skeletons, fallbacks), and restructured toward a contribution-focused flow with app implementation docs.

But keep it under 4 lines as instructed.

Here is a short summary: