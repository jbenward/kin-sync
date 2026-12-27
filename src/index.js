// kin-sync: stores encrypted blobs for Kindroid apps. It never holds a key that can read them.
const TTL = 7 * 86400, MAX = 64 * 1024, MAX_ITEMS = 200;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type,x-app,x-kin,authorization", "access-control-allow-methods": "GET,PUT,DELETE,OPTIONS" };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", ...CORS } });
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const okBox = (s) => /^[0-9a-f]{64}$/.test(s || "");
const day = (d = new Date()) => d.toISOString().slice(0, 10);

async function count(env, req, box, app, kin) {
  if (!app || !/^[a-z0-9-]{1,32}$/.test(app)) return;
  const who = await sha(env.SALT + ":w:" + box);
  const k = await sha(env.SALT + ":k:" + (kin || "-"));
  await env.DB.prepare("INSERT OR IGNORE INTO seen VALUES (?,?,?,?)").bind(day(), app, who, k).run();
}

const PAGE = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>kin-sync</title>
<style>body{font:16px system-ui;max-width:640px;margin:2em auto;padding:0 1em;background:#111;color:#eee}h1{font-size:1.3em}table{border-collapse:collapse;width:100%;margin:.5em 0 1.5em}td,th{border-bottom:1px solid #333;padding:.4em;text-align:right}td:first-child,th:first-child{text-align:left}.ok{color:#6c6}.bad{color:#f66}input,button{font:inherit;padding:.4em;background:#222;color:#eee;border:1px solid #555}</style>
<h1>kin-sync</h1><p id=h>Checking server and database…</p>
<p><input id=k type=password placeholder="admin key" size=30> <button id=b>Show counts</button></p><div id=o></div>
<script>
const $=i=>document.getElementById(i);
fetch("/health").then(r=>r.json()).then(j=>{$("h").innerHTML=j.ok?'<span class=ok>Server and database are answering.</span>':'<span class=bad>Server answers but the database does not.</span>'}).catch(()=>{$("h").innerHTML='<span class=bad>No answer from the server.</span>'});
$("k").value=localStorage.getItem("kk")||"";
async function go(){const k=$("k").value;const r=await fetch("/admin/stats",{headers:{authorization:"Bearer "+k}});if(!r.ok){$("o").textContent="Wrong key.";return}localStorage.setItem("kk",k);const j=await r.json();
const t=j.total,apps={};for(const p of ["day","week","month"])for(const x of j[p]){(apps[x.app]=apps[x.app]||{})[p]=x}
let h="<p>Everyone (counted people / unique Kins)</p><table><tr><th></th><th>Today</th><th>7 days</th><th>30 days</th></tr><tr><td>All apps</td>"+["day","week","month"].map(p=>"<td>"+t[p].people+" / "+t[p].kins+"</td>").join("")+"</tr></table><p>By app</p><table><tr><th>App</th><th>Today</th><th>7 days</th><th>30 days</th></tr>";
for(const a in apps)h+="<tr><td>"+a.replace(/[<>&]/g,"")+"</td>"+["day","week","month"].map(p=>"<td>"+(apps[a][p]?apps[a][p].people+" / "+apps[a][p].kins:"0 / 0")+"</td>").join("")+"</tr>";
$("o").innerHTML=h+"</table><p>Only people with sync switched on are counted. Names and contents are not visible here.</p>"}
$("b").onclick=go;
</script>`;

export default {
  async fetch(req, env) {
    const u = new URL(req.url), p = u.pathname.split("/").filter(Boolean);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (p.length === 0 || p[0] === "dashboard") return new Response(PAGE, { headers: { "content-type": "text/html;charset=utf-8" } });
    if (p[0] === "health") {
      try { await env.DB.prepare("SELECT 1").first(); return J({ ok: true }); } catch { return J({ ok: false }, 500); }
    }
    if (p[0] === "robots.txt") return new Response("User-agent: *\nDisallow: /admin\nDisallow: /v1\n", { headers: { "content-type": "text/plain" } });
    // Admin dashboard data: GET /admin/stats with Authorization: Bearer ADMIN_KEY
    if (p[0] === "admin") {
      if (req.headers.get("authorization") !== "Bearer " + env.ADMIN_KEY) return J({ error: "no" }, 401);
      const q = (n) => `SELECT app, COUNT(DISTINCT who) people, COUNT(DISTINCT kin) kins FROM seen WHERE day >= date('now','-${n} day') GROUP BY app`;
      const [d, w, m] = await Promise.all([1, 7, 30].map((n) => env.DB.prepare(q(n - 1)).all()));
      const all = (n) => env.DB.prepare(`SELECT COUNT(DISTINCT who) people, COUNT(DISTINCT kin) kins FROM seen WHERE day >= date('now','-${n - 1} day')`).first();
      return J({ day: d.results, week: w.results, month: m.results, total: { day: await all(1), week: await all(7), month: await all(30) } });
    }
    // Client API: /v1/<box>/<id>   (box = 64 hex chars derived from the sync key)
    if (p[0] !== "v1" || !okBox(p[1])) return J({ error: "not found" }, 404);
    const box = p[1], app = req.headers.get("x-app"), kin = req.headers.get("x-kin");
    await count(env, req, box, app, kin);
    const now = Math.floor(Date.now() / 1000);
    if (req.method === "GET" && !p[2]) {
      const kind = u.searchParams.get("kind");
      const r = await env.DB.prepare("SELECT id,kind,blob,created FROM items WHERE box=? AND expires>? ORDER BY created DESC LIMIT ?")
        .bind(box, now, MAX_ITEMS).all();
      return J({ items: r.results.filter((x) => !kind || x.kind === kind) });
    }
    if (req.method === "PUT" && p[2]) {
      const body = await req.text();
      if (body.length > MAX) return J({ error: "too big" }, 413);
      let o; try { o = JSON.parse(body); } catch { return J({ error: "bad json" }, 400); }
      if (typeof o.blob !== "string" || !/^[a-z0-9-]{1,32}$/.test(o.kind || "")) return J({ error: "bad" }, 400);
      const n = await env.DB.prepare("SELECT COUNT(*) c FROM items WHERE box=?").bind(box).first();
      if (n.c >= MAX_ITEMS) return J({ error: "full" }, 429);
      await env.DB.prepare("INSERT OR REPLACE INTO items VALUES (?,?,?,?,?,?)").bind(box, p[2].slice(0, 64), o.kind, o.blob, now, now + TTL).run();
      return J({ ok: true, expires: now + TTL });
    }
    if (req.method === "DELETE" && p[2]) {
      await env.DB.prepare("DELETE FROM items WHERE box=? AND id=?").bind(box, p[2]).run();
      return J({ ok: true });
    }
    return J({ error: "method" }, 405);
  },
  async scheduled(_e, env) {
    await env.DB.prepare("DELETE FROM items WHERE expires<?").bind(Math.floor(Date.now() / 1000)).run();
    await env.DB.prepare("DELETE FROM seen WHERE day < date('now','-400 day')").run();
  },
};
