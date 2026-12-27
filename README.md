# kin-sync
A sync program to keep all kindroid apps using the same environment data

# kin-sync

Small Cloudflare Worker + D1 that stores end-to-end encrypted items for Ben's Kindroid apps. See DESIGN.md.
Live at https://kin-sync.kinapps-sync.workers.dev (secrets ADMIN_KEY and SALT live only in Cloudflare, never in this repo).
API: `PUT/GET/DELETE /v1/<64-hex box>/<id>` with headers `x-app`, `x-kin`; `GET /admin/stats` with Bearer ADMIN_KEY.
