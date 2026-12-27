// kin-sync: stores encrypted blobs for Kindroid apps. It never holds a key that can read them.
const TTL = 7 * 86400, MAX = 64 * 1024, MAX_ITEMS = 200;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type,x-app,x-kin,x-src,x-ver,authorization", "access-control-allow-methods": "GET,PUT,DELETE,OPTIONS" };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", ...CORS } });
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const okBox = (s) => /^[0-9a-f]{64}$/.test(s || "");
const day = (d = new Date()) => d.toISOString().slice(0, 10);

async function count(env, req, box, app, kin) {
  if (!app || !/^[a-z0-9-]{1,32}$/.test(app)) return;
  // Traffic by hour: totals only (no person or Kin), split into started by hand ("user") and scheduled ("auto").
  const src = req.headers.get("x-src") === "user" ? "user" : "auto";
  const hour = new Date().toISOString().slice(0, 13);
  await env.DB.prepare("INSERT INTO hourly (hour,app,src,n) VALUES (?,?,?,1) ON CONFLICT(hour,app,src) DO UPDATE SET n=n+1").bind(hour, app, src).run();
  const who = await sha(env.SALT + ":w:" + box);
  const k = await sha(env.SALT + ":k:" + (kin || "-"));
  await env.DB.prepare("INSERT OR IGNORE INTO seen VALUES (?,?,?,?)").bind(day(), app, who, k).run();
  // New vs returning: the first day a (hashed) person was seen. App versions: one row per person per app per day.
  await env.DB.prepare("INSERT OR IGNORE INTO people (who, first) VALUES (?,?)").bind(who, day()).run();
  const ver = (req.headers.get("x-ver") || "").slice(0, 16);
  if (/^[0-9a-z.+-]{1,16}$/i.test(ver)) await env.DB.prepare("INSERT OR IGNORE INTO verseen (day,app,ver,who) VALUES (?,?,?,?)").bind(day(), app, ver, who).run();
}
// Failed syncs the server can see: rejected requests (too big, box full, bad request) and decrypt failures the app reports.
async function fail(env, app, code) {
  if (!app || !/^[a-z0-9-]{1,32}$/.test(app)) return;
  await env.DB.prepare("INSERT INTO errs (hour,app,code,n) VALUES (?,?,?,1) ON CONFLICT(hour,app,code) DO UPDATE SET n=n+1").bind(new Date().toISOString().slice(0, 13), app, code).run();
}

const PAGE = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>kin-sync</title>
<style>body{font:16px system-ui;max-width:760px;margin:2em auto;padding:0 1em;background:#111;color:#eee}h1{font-size:1.3em}h2{font-size:1.05em;margin:1.6em 0 .3em}table{border-collapse:collapse;width:100%;margin:.5em 0 1.5em}td,th{border-bottom:1px solid #333;padding:.4em;text-align:right}td:first-child,th:first-child{text-align:left}.ok{color:#6c6}.bad{color:#f66}.m{color:#999;font-size:.85em}input,button{font:inherit;padding:.4em;background:#222;color:#eee;border:1px solid #555}svg{width:100%;height:auto;display:block;background:#181818}.k i{display:inline-block;width:.8em;height:.8em;margin:0 .3em 0 .8em;vertical-align:middle}</style>
<h1>kin-sync</h1><p id=h>Checking server and database…</p>
<p><input id=k type=password placeholder="admin key" size=30> <button id=b>Show counts</button></p><div id=o></div>
<script>
const $=i=>document.getElementById(i), TZ="America/New_York", USER="#5ec2ff", AUTO="#8a8a8a", P="#5ec2ff", K="#ffb454";
fetch("/health").then(r=>r.json()).then(j=>{$("h").innerHTML=j.ok?'<span class=ok>Server and database are answering.</span>':'<span class=bad>Server answers but the database does not.</span>'}).catch(()=>{$("h").innerHTML='<span class=bad>No answer from the server.</span>'});
$("k").value=localStorage.getItem("kk")||"";
const esc=s=>String(s).replace(/[<>&"]/g,"");
const parts=(d,o)=>Object.fromEntries(new Intl.DateTimeFormat("en-US",Object.assign({timeZone:TZ},o)).formatToParts(d).map(x=>[x.type,x.value]));
// "2026-12-27T17" (UTC hour) -> local date, hour of day (0-23) in New York
function local(h){const d=new Date(h+":00:00Z");const p=parts(d,{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"});return{date:p.year+"-"+p.month+"-"+p.day,hr:+p.hour,d:d}}
function bars(title,note,items,w,series){ // items: [{label,vals:[n,n]}] stacked, series: [{name,color}]
  const H=170,L=34,B=24,max=Math.max(1,...items.map(i=>i.vals.reduce((a,b)=>a+b,0))),bw=(w-L)/items.length;
  let g="";for(const f of [0,.5,1]){const y=H-B-(H-B-8)*f;g+='<line x1="'+L+'" x2="'+w+'" y1="'+y+'" y2="'+y+'" stroke="#333"/><text x="'+(L-4)+'" y="'+(y+4)+'" fill="#999" font-size="10" text-anchor="end">'+Math.round(max*f)+'</text>'}
  items.forEach((it,i)=>{let y=H-B;it.vals.forEach((v,j)=>{const h=(H-B-8)*v/max;y-=h;if(v)g+='<rect x="'+(L+i*bw+1)+'" y="'+y+'" width="'+Math.max(1,bw-2)+'" height="'+h+'" fill="'+series[j].color+'"><title>'+esc(it.label)+": "+v+" "+series[j].name+'</title></rect>'});
    if(it.tick)g+='<text x="'+(L+i*bw+bw/2)+'" y="'+(H-8)+'" fill="#999" font-size="10" text-anchor="middle">'+esc(it.tick)+'</text>'});
  return '<h2>'+title+'</h2><div class=m>'+note+'</div><svg viewBox="0 0 '+w+' '+H+'" role=img aria-label="'+esc(title)+'">'+g+'</svg><div class="k m">'+series.map(s=>'<i style="background:'+s.color+'"></i>'+s.name).join(" ")+'</div>'}
function lines(title,note,days,w){ // days: [{day, people, kins}]
  const H=170,L=34,B=24,max=Math.max(1,...days.map(d=>Math.max(d.people,d.kins))),n=Math.max(1,days.length-1);
  const x=i=>L+(w-L-6)*i/n, y=v=>H-B-(H-B-8)*v/max;let g="";
  for(const f of [0,.5,1]){const yy=y(max*f);g+='<line x1="'+L+'" x2="'+w+'" y1="'+yy+'" y2="'+yy+'" stroke="#333"/><text x="'+(L-4)+'" y="'+(yy+4)+'" fill="#999" font-size="10" text-anchor="end">'+Math.round(max*f)+'</text>'}
  for(const [key,c] of [["people",P],["kins",K]]){g+='<polyline fill="none" stroke="'+c+'" stroke-width="2" points="'+days.map((d,i)=>x(i)+","+y(d[key])).join(" ")+'"/>';days.forEach((d,i)=>{g+='<circle cx="'+x(i)+'" cy="'+y(d[key])+'" r="3" fill="'+c+'"><title>'+esc(d.day)+": "+d[key]+" "+key+'</title></circle>'})}
  days.forEach((d,i)=>{if(i%7==0||i==days.length-1)g+='<text x="'+x(i)+'" y="'+(H-8)+'" fill="#999" font-size="10" text-anchor="middle">'+esc(d.day.slice(5))+'</text>'});
  return '<h2>'+title+'</h2><div class=m>'+note+'</div><svg viewBox="0 0 '+w+' '+H+'" role=img aria-label="'+esc(title)+'">'+g+'</svg><div class="k m"><i style="background:'+P+'"></i>People <i style="background:'+K+'"></i>Kins</div>'}
async function go(){const k=$("k").value;const r=await fetch("/admin/stats",{headers:{authorization:"Bearer "+k}});if(!r.ok){$("o").textContent="Wrong key.";return}localStorage.setItem("kk",k);const j=await r.json();
const t=j.total,apps={};for(const p of ["day","week","month"])for(const x of j[p]){(apps[x.app]=apps[x.app]||{})[p]=x}
let h="<h2>Everyone (people / unique Kins)</h2><table><tr><th></th><th>Today</th><th>7 days</th><th>30 days</th></tr><tr><td>All apps</td>"+["day","week","month"].map(p=>"<td>"+t[p].people+" / "+t[p].kins+"</td>").join("")+"</tr></table><h2>By app</h2><table><tr><th>App</th><th>Today</th><th>7 days</th><th>30 days</th></tr>";
for(const a in apps)h+="<tr><td>"+esc(a)+"</td>"+["day","week","month"].map(p=>"<td>"+(apps[a][p]?apps[a][p].people+" / "+apps[a][p].kins:"0 / 0")+"</td>").join("")+"</tr>";
h+="</table>";
const S=[{name:"started by a person",color:USER},{name:"scheduled",color:AUTO}], hrs={};
for(const x of j.hourly){const o=hrs[x.hour]=hrs[x.hour]||[0,0];o[x.src==="user"?0:1]+=x.n}
const now=Date.now(),last=[];for(let i=47;i>=0;i--){const hh=new Date(Math.floor(now/36e5)*36e5-i*36e5).toISOString().slice(0,13),l=local(hh);last.push({label:l.date+" "+l.hr+":00",vals:hrs[hh]||[0,0],tick:l.hr%6==0?(l.hr==0?l.date.slice(5):l.hr+":00"):""})}
h+=bars("Traffic, last 48 hours (New York time)","Requests per hour. Totals only: nobody's own activity is tracked by hour.",last,720,S);
const byHr=Array.from({length:24},(_,i)=>({label:i+":00",vals:[0,0],tick:i%3==0?i+":00":""}));
for(const hh in hrs){const l=local(hh);byHr[l.hr].vals[0]+=hrs[hh][0];byHr[l.hr].vals[1]+=hrs[hh][1]}
h+=bars("Busiest hours of the day, last 14 days (New York time)","Requests added up by hour of the day. Look at the blue part for when people are really active.",byHr,720,S);
h+=lines("People and Kins per day, last 30 days","Everyone with sync on who used an app that day.",j.dailyAll,720);
const fr={};for(const x of j.fresh)fr[x.day]=x.n;
h+=bars("New and returning people, last 30 days","A person is one sync key. New = first time the server has seen that key. Counts start from the day this feature went live.",j.dailyAll.map((d,i)=>({label:d.day,vals:[Math.min(d.people,fr[d.day]||0),Math.max(0,d.people-(fr[d.day]||0))],tick:i%7==0?d.day.slice(5):""})),720,[{name:"new",color:K},{name:"returning",color:P}]);
h+="<h2>How many apps each person uses, last 30 days</h2><table><tr><th>Apps connected</th><th>People</th></tr>"+(j.napps.length?j.napps.map(x=>"<tr><td>"+x.n+"</td><td>"+x.people+"</td></tr>").join(""):"<tr><td>none yet</td><td>0</td></tr>")+"</table>";
h+="<h2>App versions in use, last 7 days</h2><table><tr><th>App</th><th>Version</th><th>People</th></tr>"+(j.vers.length?j.vers.map(x=>"<tr><td>"+esc(x.app)+"</td><td>"+esc(x.ver)+"</td><td>"+x.people+"</td></tr>").join(""):"<tr><td colspan=3>none yet</td></tr>")+"</table>";
const NAMES={"decrypt":"could not unscramble (another key or damaged)","400":"bad request","413":"too big","429":"box full"},ft={};
for(const x of j.errs){const kk=x.app+"|"+x.code;ft[kk]=(ft[kk]||0)+x.n}
h+="<h2>Failed syncs the server saw, last 30 days</h2><table><tr><th>App</th><th>What</th><th>Times</th></tr>"+(Object.keys(ft).length?Object.keys(ft).map(kk=>{const[a,c]=kk.split("|");return "<tr><td>"+esc(a)+"</td><td>"+esc(NAMES[c]||c)+"</td><td>"+ft[kk]+"</td></tr>"}).join(""):"<tr><td colspan=3>none</td></tr>")+"</table><div class=m>Syncs that never reach the server (no connection) can't be counted here.</div>";
$("o").innerHTML=h+'<p class=m>Only people with sync switched on are counted. Names and contents are not visible here.</p>'}
$("b").onclick=go;
</script>`;

export default {
  async fetch(req, env) {
    const res = await handle(req, env);
    const p = new URL(req.url).pathname.split("/").filter(Boolean);
    if (res.status >= 400 && p[0] === "v1" && p[1] !== "report" && req.method !== "OPTIONS") { try { await fail(env, req.headers.get("x-app"), String(res.status)); } catch {} }
    return res;
  },
  async scheduled(_e, env) { await cleanup(env); },
};
async function cleanup(env) {
  await env.DB.prepare("DELETE FROM items WHERE expires<?").bind(Math.floor(Date.now() / 1000)).run();
  await env.DB.prepare("DELETE FROM seen WHERE day < date('now','-400 day')").run();
  await env.DB.prepare("DELETE FROM verseen WHERE day < date('now','-60 day')").run();
  await env.DB.prepare("DELETE FROM hourly WHERE hour < strftime('%Y-%m-%dT%H','now','-60 day')").run();
  await env.DB.prepare("DELETE FROM errs WHERE hour < strftime('%Y-%m-%dT%H','now','-60 day')").run();
}
async function handle(req, env) {
  {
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
      const hourly = await env.DB.prepare("SELECT hour, app, src, n FROM hourly WHERE hour >= strftime('%Y-%m-%dT%H','now','-14 day') ORDER BY hour").all();
      const daily = await env.DB.prepare("SELECT day, app, COUNT(DISTINCT who) people, COUNT(DISTINCT kin) kins FROM seen WHERE day >= date('now','-29 day') GROUP BY day, app ORDER BY day").all();
      const dailyAll = await env.DB.prepare("SELECT day, COUNT(DISTINCT who) people, COUNT(DISTINCT kin) kins FROM seen WHERE day >= date('now','-29 day') GROUP BY day ORDER BY day").all();
      const fresh = await env.DB.prepare("SELECT first day, COUNT(*) n FROM people WHERE first >= date('now','-29 day') GROUP BY first").all();
      const napps = await env.DB.prepare("SELECT n, COUNT(*) people FROM (SELECT who, COUNT(DISTINCT app) n FROM seen WHERE day >= date('now','-29 day') GROUP BY who) GROUP BY n ORDER BY n").all();
      const vers = await env.DB.prepare("SELECT app, ver, COUNT(DISTINCT who) people FROM verseen WHERE day >= date('now','-6 day') GROUP BY app, ver ORDER BY app, ver DESC").all();
      const errs = await env.DB.prepare("SELECT substr(hour,1,10) day, app, code, SUM(n) n FROM errs WHERE hour >= strftime('%Y-%m-%dT%H','now','-29 day') GROUP BY day, app, code ORDER BY day").all();
      return J({ fresh: fresh.results, napps: napps.results, vers: vers.results, errs: errs.results, day: d.results, week: w.results, month: m.results, total: { day: await all(1), week: await all(7), month: await all(30) }, hourly: hourly.results, daily: daily.results, dailyAll: dailyAll.results });
    }
    // A decrypt failure the app noticed (another key, or damaged data): totals only, nothing about whose.
    if (req.method === "POST" && p[0] === "v1" && p[1] === "report") { await fail(env, req.headers.get("x-app"), "decrypt"); return J({ ok: true }); }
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
  }
}
