import { createClient } from "jsr:@supabase/supabase-js@2";

// War map API. Sign-in is shared with the Honor Tracker: the browser signs in through rep-api-g2 and sends
// the same session token here. This function only reads the account tables to check that token, and only
// writes the wm_* tables and the "wm-maps" storage bucket.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const AUTH = { accounts: "g2_accounts", sessions: "g2_sessions" };
const BUCKET = "wm-maps";
const SIGNED_URL_SECONDS = 60 * 60 * 12;
const KINDS = ["riders", "extraordinary", "golden", "fliers", "infantry", "majors", "stormwardens", "empress", "ration_prod", "ration_store", "other"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-session-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: CORS });

async function getMe(token: string | null) {
  if (!token) return null;
  const { data: s } = await admin.from(AUTH.sessions).select("account_id, expires_at").eq("token", token).maybeSingle();
  if (!s || new Date((s as any).expires_at) < new Date()) return null;
  const { data: a } = await admin.from(AUTH.accounts).select("id, character_name, is_dm, must_change_password").eq("id", (s as any).account_id).maybeSingle();
  return a as { id: string; character_name: string; is_dm: boolean; must_change_password: boolean } | null;
}

// ---------- cleaning input ----------
const str = (v: unknown, max = 200) => String(v ?? "").slice(0, max);
const num01 = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5; };
function cleanStats(rows: unknown) {
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 60).map((r: any) => {
    const kind = KINDS.includes(r?.kind) ? r.kind : "other";
    let value: number | string | null = null;
    if (kind === "other") value = r?.value == null || r.value === "" ? null : str(r.value, 120);
    else if (r?.value !== null && r?.value !== "" && r?.value !== undefined && Number.isFinite(Number(r.value))) value = Math.max(0, Math.round(Number(r.value)));
    return { id: str(r?.id || crypto.randomUUID(), 64), label: str(r?.label, 80) || "Untitled", kind, value, hidden: !!r?.hidden };
  });
}
function cleanColor(c: unknown) { const s = String(c ?? ""); return /^#[0-9a-fA-F]{6}$/.test(s) ? s : "#888888"; }
function cleanCity(c: any) {
  return { map_id: c.map_id, name: str(c.name, 80) || "Unnamed", x: num01(c.x), y: num01(c.y), side_id: c.side_id || null,
    is_capital: !!c.is_capital, hidden: !!c.hidden, stats: cleanStats(c.stats), notes: str(c.notes, 8000), dm_notes: str(c.dm_notes, 8000),
    updated_at: new Date().toISOString() };
}
function cleanTroop(t: any) {
  return { map_id: t.map_id, name: str(t.name, 80) || "Unnamed force", x: num01(t.x), y: num01(t.y), side_id: t.side_id || null,
    force_type: ["dragon", "flier", "ground"].includes(t.force_type) ? t.force_type : "ground",
    speed: Math.max(1, Math.min(5, parseInt(t.speed) || 3)),
    order: cleanOrder(t.order),
    status: str(t.status, 60), hidden: !!t.hidden, stats: cleanStats(t.stats), notes: str(t.notes, 8000), dm_notes: str(t.dm_notes, 8000),
    updated_at: new Date().toISOString() };
}
const pt = (p: any) => ({ x: num01(p?.x), y: num01(p?.y) });
function cleanOrder(o: any) {
  if (!o || typeof o !== "object") return null;
  const days = Number(o.days);
  return { from: pt(o.from), to: pt(o.to), pts: Array.isArray(o.pts) ? o.pts.slice(0, 400).map(pt) : [], days: Number.isFinite(days) && days > 0 ? days : 1,
    depart: cleanDate(o.depart) ?? "0610-09-22", dest_city: o.dest_city ? str(o.dest_city, 64) : null, route: str(o.route, 60) };
}
const TAGS_MAX = 20;
function cleanPerson(x: any) {
  return { map_id: x.map_id, name: str(x.name, 80) || "Unnamed", side_id: x.side_id || null,
    tags: Array.isArray(x.tags) ? x.tags.slice(0, TAGS_MAX).map((t: unknown) => str(t, 40)).filter(Boolean) : [],
    city_id: x.city_id || null, troop_id: x.troop_id || null, hidden: !!x.hidden, notes: str(x.notes, 8000), dm_notes: str(x.dm_notes, 8000),
    updated_at: new Date().toISOString() };
}
function cleanScale(s: any) {
  if (!s || typeof s !== "object") return {};
  const days = Number(s.days);
  return { ax: num01(s.ax), ay: num01(s.ay), bx: num01(s.bx), by: num01(s.by), days: Number.isFinite(days) && days > 0 ? days : 1,
    from: str(s.from, 60), to: str(s.to, 60) };
}
const B64 = /^[A-Za-z0-9+/=]*$/;
function cleanTerrain(t: any) {
  const cols = parseInt(t?.cols), rows = parseInt(t?.rows), data = String(t?.data ?? ""), blocked = String(t?.blocked ?? "");
  if (!(cols > 0 && cols <= 600 && rows > 0 && rows <= 600) || data.length > 70000 || blocked.length > 70000 || !B64.test(data) || !B64.test(blocked)) return {};
  return { cols, rows, data, blocked };
}
// Rivers: up to 200 polylines of up to 2000 points each, as [x, y] pairs in 0..1.
function cleanRivers(r: any) {
  if (!Array.isArray(r)) return [];
  return r.slice(0, 200).map((line: any) => Array.isArray(line) ? line.slice(0, 2000).map((pt: any) => [num01(pt?.[0]), num01(pt?.[1])]) : [])
    .filter((l: any[]) => l.length > 1);
}
function cleanDate(d: unknown) { const s = String(d ?? ""); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; }
// Combat and movement rules, editable by the DM. Numbers only; anything else falls back to the defaults on the page.
function cleanRules(r: any) {
  const out: Record<string, unknown> = {};
  if (!r || typeof r !== "object") return out;
  for (const [k, v] of Object.entries(r).slice(0, 60)) {
    if (!/^[a-z_]{1,40}$/.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean") out[k] = v;
    else if (typeof v === "string" && v.length <= 40) out[k] = v;
  }
  return out;
}

// Very rough combat power for forces players only see as an estimate (same math as the page, known numbers only).
function roughCp(stats: any[], people: any[], rules: any) {
  const R = { rider: 250, extraordinary: 1000, golden: 5000, flier: 50, infantry: 1, major: 9000, storm_mult: 1.1, ...rules };
  const sum = (k: string) => (stats ?? []).filter((r) => r.kind === k && typeof r.value === "number").reduce((a, r) => a + r.value, 0);
  const e = sum("extraordinary"), g = sum("golden"), m = sum("majors");
  let cp = Math.max(0, sum("riders") - e - g) * R.rider + e * R.extraordinary + g * R.golden + Math.max(0, sum("fliers") - m) * R.flier + m * R.major + sum("infantry") * R.infantry;
  let storm = sum("stormwardens");
  for (const p of people) {
    const t = new Set((p.tags ?? []).map((x: string) => x.toLowerCase()));
    const ex = t.has("extraordinary"), go = t.has("golden one") || t.has("golden");
    if (ex || go) cp += (ex ? R.extraordinary : 0) + (go ? R.golden : 0); else if (t.has("rider")) cp += R.rider;
    if (t.has("major")) cp += R.major; else if (t.has("flier")) cp += R.flier;
    if (t.has("infantry")) cp += R.infantry;
    if (t.has("stormwarden")) storm++;
  }
  if (storm > 0) cp *= R.storm_mult;
  if (cp <= 0) return null;
  const mag = Math.pow(10, Math.floor(Math.log10(cp)));
  return Math.round(cp / mag) * mag;
}
// Players never receive hidden cities, hidden forces, hidden info rows, or DM notes.
function maskCity(c: any) { const { dm_notes, ...rest } = c; return { ...rest, stats: (c.stats ?? []).filter((r: any) => !r.hidden) }; }

async function signedUrl(path: string | null) {
  if (!path) return null;
  const { data } = await admin.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  return data?.signedUrl ?? null;
}
async function getRev() {
  const { data } = await admin.from("wm_meta").select("value").eq("key", "rev").maybeSingle();
  return Number((data as any)?.value ?? 0);
}
async function bump() { await admin.rpc("wm_bump_rev"); }
async function log(map_id: string | null, lines: unknown) {
  const arr = (Array.isArray(lines) ? lines : [lines]).map((l) => str(l, 500)).filter(Boolean).slice(0, 50);
  if (arr.length) await admin.from("wm_log").insert(arr.map((body) => ({ map_id, body })));
}

async function getCalendar() {
  const { data } = await admin.from("wm_meta").select("value").eq("key", "calendar").maybeSingle();
  return (data as any)?.value ?? { date: "0610-09-22" };
}
async function getRules() {
  const { data } = await admin.from("wm_meta").select("value").eq("key", "rules").maybeSingle();
  return (data as any)?.value ?? {};
}
async function stateFor(mapId: string | null, asDm: boolean) {
  const { data: maps } = await admin.from("wm_maps").select("*").order("sort_order").order("created_at");
  const list = (maps ?? []) as any[];
  const map = list.find((m) => m.id === mapId) ?? list.find((m) => m.is_default) ?? list[0] ?? null;
  const [sidesR, citiesR, troopsR, rev, rules, calendar, peopleR] = await Promise.all([
    admin.from("wm_sides").select("*").order("sort_order").order("created_at"),
    map ? admin.from("wm_cities").select("*").eq("map_id", map.id) : Promise.resolve({ data: [] }),
    map ? admin.from("wm_troops").select("*").eq("map_id", map.id) : Promise.resolve({ data: [] }),
    getRev(),
    getRules(),
    getCalendar(),
    map ? admin.from("wm_people").select("*").eq("map_id", map.id).order("name") : Promise.resolve({ data: [] }),
  ]);
  let people = (peopleR as any).data ?? [];
  let cities = (citiesR as any).data ?? [];
  let troops = (troopsR as any).data ?? [];
  let logRows: any[] = [];
  if (asDm && map) {
    const { data } = await admin.from("wm_log").select("body, at").eq("map_id", map.id).order("at", { ascending: false }).limit(150);
    logRows = data ?? [];
  }
  if (!asDm) {
    const sides: Record<string, any> = {};
    (sidesR.data ?? []).forEach((s: any) => { sides[s.id] = s; });
    const forcesMode = (sid: string | null) => (sid && sides[sid]?.player_forces) || "exact";
    const peopleOk = (sid: string | null) => !sid || sides[sid]?.player_people !== false;
    cities = cities.filter((c: any) => !c.hidden).map(maskCity);
    const cityIds = new Set(cities.map((c: any) => c.id));
    const out: any[] = [];
    for (const t of troops) {
      if (t.hidden) continue;
      const mode = forcesMode(t.side_id);
      if (mode === "hidden") continue;
      if (mode === "estimate") {
        const sideName = sides[t.side_id]?.name ?? "Unknown";
        out.push({ id: t.id, map_id: t.map_id, side_id: t.side_id, x: t.x, y: t.y, force_type: t.force_type, speed: null, name: `${sideName} force`,
          status: "", hidden: false, stats: [], notes: "", order: null, estimate: roughCp(t.stats, people.filter((p: any) => p.troop_id === t.id), rules) });
        continue;
      }
      out.push(maskCity(t));
    }
    const exactTroops = new Set(out.filter((t) => t.estimate === undefined).map((t) => t.id));
    troops = out;
    people = people.filter((p: any) => !p.hidden && peopleOk(p.side_id) && (p.city_id ? cityIds.has(p.city_id) : p.troop_id ? exactTroops.has(p.troop_id) : true))
      .map(({ dm_notes, ...rest }: any) => rest);
  }
  return {
    maps: list.map((m) => ({ id: m.id, name: m.name, is_default: m.is_default })),
    map: map ? { ...map, image_url: await signedUrl(map.image_path) } : null,
    sides: sidesR.data ?? [], cities, troops, log: logRows, rev, rules, calendar, people,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let p: any = {};
  try { p = await req.json(); } catch { /* empty */ }
  const action = String(p.action ?? "");
  try {
    const me = await getMe(req.headers.get("x-session-token"));
    if (!me) return json({ error: "Not authenticated" }, 401);
    if (me.must_change_password) return json({ error: "Password change required", must_change_password: true }, 403);

    if (action === "state") return json({ ...(await stateFor(p.map_id ?? null, me.is_dm)), is_dm: me.is_dm });
    if (action === "rev") return json({ rev: await getRev() });
    if (action === "preview_state") {
      if (!me.is_dm) return json({ error: "DM only" }, 403);
      return json({ ...(await stateFor(p.map_id ?? null, false)), is_dm: false });
    }

    // ---------- DM ONLY ----------
    if (!me.is_dm) return json({ error: "DM only" }, 403);

    if (action === "upload_url") {
      const ext = (String(p.filename ?? "").match(/\.(jpe?g|png|webp)$/i)?.[1] ?? "jpg").toLowerCase();
      const path = `${crypto.randomUUID()}.${ext}`;
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error) return json({ error: error.message }, 400);
      return json({ path, signed_url: data.signedUrl, token: data.token });
    }
    if (action === "save_map") {
      const m = p.map ?? {};
      const row: any = { updated_at: new Date().toISOString() };
      if ("name" in m) row.name = str(m.name, 80) || "Untitled map";
      if ("image_path" in m) row.image_path = m.image_path ? str(m.image_path, 200) : null;
      if ("img_w" in m) row.img_w = Math.max(1, parseInt(m.img_w) || 1);
      if ("img_h" in m) row.img_h = Math.max(1, parseInt(m.img_h) || 1);
      if ("scale" in m) row.scale = cleanScale(m.scale);
      if ("terrain" in m) row.terrain = cleanTerrain(m.terrain);
      if ("rivers" in m) row.rivers = cleanRivers(m.rivers);
      if (m.is_default) { await admin.from("wm_maps").update({ is_default: false }).neq("id", m.id ?? "00000000-0000-0000-0000-000000000000"); row.is_default = true; }
      let id = m.id;
      if (id) {
        const { error } = await admin.from("wm_maps").update(row).eq("id", id);
        if (error) return json({ error: error.message }, 400);
      } else {
        if (!row.name) row.name = "Untitled map";
        const { count } = await admin.from("wm_maps").select("id", { count: "exact", head: true });
        if (!count) row.is_default = true;
        const { data, error } = await admin.from("wm_maps").insert(row).select("id").single();
        if (error) return json({ error: error.message }, 400);
        id = (data as any).id;
      }
      await bump();
      return json({ ok: true, id });
    }
    if (action === "delete_map") {
      const { data: m } = await admin.from("wm_maps").select("image_path").eq("id", p.map_id).maybeSingle();
      const { error } = await admin.from("wm_maps").delete().eq("id", p.map_id);
      if (error) return json({ error: error.message }, 400);
      if ((m as any)?.image_path) await admin.storage.from(BUCKET).remove([(m as any).image_path]);
      await bump();
      return json({ ok: true });
    }
    if (action === "save_side") {
      const s = p.side ?? {};
      const row = { name: str(s.name, 60) || "New side", color: cleanColor(s.color), template: cleanStats(s.template), sort_order: parseInt(s.sort_order) || 0,
        player_people: s.player_people !== false, player_forces: ["exact", "estimate", "hidden"].includes(s.player_forces) ? s.player_forces : "exact" };
      const q = s.id ? admin.from("wm_sides").update(row).eq("id", s.id).select("id").single() : admin.from("wm_sides").insert(row).select("id").single();
      const { data, error } = await q;
      if (error) return json({ error: error.message }, 400);
      await bump();
      return json({ ok: true, id: (data as any).id });
    }
    if (action === "delete_side") {
      const { error } = await admin.from("wm_sides").delete().eq("id", p.side_id);
      if (error) return json({ error: error.message }, 400);
      await bump();
      return json({ ok: true });
    }
    // One call for any set of city/force changes, so a transfer or a hypothetical plan lands together.
    if (action === "commit") {
      const ids: Record<string, string> = {};
      for (const c of (p.cities ?? []).slice(0, 300)) {
        const row = cleanCity(c);
        if (c.id && !String(c.id).startsWith("tmp_")) {
          const { error } = await admin.from("wm_cities").upsert({ id: c.id, ...row }, { onConflict: "id" });
          if (error) return json({ error: error.message }, 400);
        } else {
          const { data, error } = await admin.from("wm_cities").insert(row).select("id").single();
          if (error) return json({ error: error.message }, 400);
          if (c.id) ids[c.id] = (data as any).id;
        }
      }
      for (const t of (p.troops ?? []).slice(0, 300)) {
        const row = cleanTroop(t);
        if (t.id && !String(t.id).startsWith("tmp_")) {
          const { error } = await admin.from("wm_troops").upsert({ id: t.id, ...row }, { onConflict: "id" });
          if (error) return json({ error: error.message }, 400);
        } else {
          const { data, error } = await admin.from("wm_troops").insert(row).select("id").single();
          if (error) return json({ error: error.message }, 400);
          if (t.id) ids[t.id] = (data as any).id;
        }
      }
      const fix = (v: any) => (v && ids[v]) || v || null;
      for (const x of (p.people ?? []).slice(0, 500)) {
        const row = cleanPerson({ ...x, map_id: p.map_id, city_id: fix(x.city_id), troop_id: fix(x.troop_id) });
        if (x.id && !String(x.id).startsWith("tmp_")) {
          const { error } = await admin.from("wm_people").upsert({ id: x.id, ...row }, { onConflict: "id" });
          if (error) return json({ error: error.message }, 400);
        } else {
          const { data, error } = await admin.from("wm_people").insert(row).select("id").single();
          if (error) return json({ error: error.message }, 400);
          if (x.id) ids[x.id] = (data as any).id;
        }
      }
      const delP = (p.delete_people ?? []).filter((x: string) => x && !x.startsWith("tmp_"));
      if (delP.length) await admin.from("wm_people").delete().in("id", delP);
      const delC = (p.delete_cities ?? []).filter((x: string) => x && !x.startsWith("tmp_"));
      const delT = (p.delete_troops ?? []).filter((x: string) => x && !x.startsWith("tmp_"));
      if (delC.length) await admin.from("wm_cities").delete().in("id", delC);
      if (delT.length) await admin.from("wm_troops").delete().in("id", delT);
      if (p.date) {
        const date = cleanDate(p.date);
        if (date) await admin.from("wm_meta").upsert({ key: "calendar", value: { date }, updated_at: new Date().toISOString() }, { onConflict: "key" });
      }
      await log(p.map_id ?? null, p.log ?? []);
      await bump();
      return json({ ok: true, ids });
    }
    if (action === "set_date") {
      const date = cleanDate(p.date);
      if (!date) return json({ error: "Bad date" }, 400);
      const { error } = await admin.from("wm_meta").upsert({ key: "calendar", value: { date }, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) return json({ error: error.message }, 400);
      if (p.log) await log(p.map_id ?? null, p.log);
      await bump();
      return json({ ok: true });
    }
    if (action === "save_rules") {
      const { error } = await admin.from("wm_meta").upsert({ key: "rules", value: cleanRules(p.rules), updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) return json({ error: error.message }, 400);
      await bump();
      return json({ ok: true });
    }
    if (action === "clear_log") {
      await admin.from("wm_log").delete().eq("map_id", p.map_id);
      return json({ ok: true });
    }
    if (action === "export_all") {
      const [maps, sides, cities, troops, logR, people] = await Promise.all([
        admin.from("wm_maps").select("*"), admin.from("wm_sides").select("*"), admin.from("wm_cities").select("*"),
        admin.from("wm_troops").select("*"), admin.from("wm_log").select("*").order("at"), admin.from("wm_people").select("*"),
      ]);
      return json({ exported_at: new Date().toISOString(), maps: maps.data, sides: sides.data, cities: cities.data, troops: troops.data, people: people.data, log: logR.data });
    }
    return json({ error: "Unknown action: " + action }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
