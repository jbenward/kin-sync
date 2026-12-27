# kin-sync design (2026-12-27)
- Cloudflare Worker + D1 (free plan). Items are AES-GCM blobs; server cannot read them. 7-day expiry, 64 KB/item, 200 items/box.
- Sync key: first app generates ~128-bit random key, shown in word groups; person copies it to other apps (Ctrl+V route).
  App derives (HKDF) box = 64-hex lookup token (sent in URL) and an AES key (never sent). Keep key in `kin files`, not a secret: grant.
- Apps declare `net:<worker host>` only (no net:*). Listing + in-app sync screen must say usage is counted anonymously.
- Counts: salted SHA-256 of box and of kin id, one row/day/app; /admin/stats (Bearer ADMIN_KEY) returns people+kins per day/week/month per app. Counts only people with sync on.
- Risks: lost key = unrecoverable; Library review could read "enter a key" as asking for a code (mitigation: app-generated, stated purpose).
- TODO: create D1, set ADMIN_KEY and SALT secrets, set neutral workers.dev subdomain, deploy, write client lib (src/feed.js in Relationships / Intimacy Tracker was built to swap), dashboard page.
