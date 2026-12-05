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
    status: str(t.status, 60), hidden: !!t.hidden, stats: cleanStats(t.stats), notes: str(t.notes, 8000), dm_notes: str(t.dm_notes, 8000),
    updated_at: new Date().toISOString() };
}
function cleanScale(s: any) {
  if (!s || typeof s !== "object") return {};
  const days = Number(s.days);
  return { ax: num01(s.ax), ay: num01(s.ay), bx: num01(s.bx), by: num01(s.by), days: Number.isFinite(days) && days > 0 ? days : 1,
    from: str(s.from, 60), to: str(s.to, 60) };
}
function cleanTerrain(t: any) {
  const cols = parseInt(t?.cols), rows = parseInt(t?.rows), data = String(t?.data ?? "");
  if (!(cols > 0 && cols <= 600 && rows > 0 && rows <= 600) || data.length > 70000 || !/^[A-Za-z0-9+/=]*$/.test(data)) return {};
  return { cols, rows, data };
}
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

async function getRules() {
  const { data } = await admin.from("wm_meta").select("value").eq("key", "rules").maybeSingle();
  return (data as any)?.value ?? {};
}
async function stateFor(mapId: string | null, asDm: boolean) {
  const { data: maps } = await admin.from("wm_maps").select("*").order("sort_order").order("created_at");
  const list = (maps ?? []) as any[];
  const map = list.find((m) => m.id === mapId) ?? list.find((m) => m.is_default) ?? list[0] ?? null;
  const [sidesR, citiesR, troopsR, rev, rules] = await Promise.all([
    admin.from("wm_sides").select("*").order("sort_order").order("created_at"),
    map ? admin.from("wm_cities").select("*").eq("map_id", map.id) : Promise.resolve({ data: [] }),
    map ? admin.from("wm_troops").select("*").eq("map_id", map.id) : Promise.resolve({ data: [] }),
    getRev(),
    getRules(),
  ]);
  let cities = (citiesR as any).data ?? [];
  let troops = (troopsR as any).data ?? [];
  let logRows: any[] = [];
  if (asDm && map) {
    const { data } = await admin.from("wm_log").select("body, at").eq("map_id", map.id).order("at", { ascending: false }).limit(150);
    logRows = data ?? [];
  }
  if (!asDm) {
    cities = cities.filter((c: any) => !c.hidden).map(maskCity);
    troops = troops.filter((t: any) => !t.hidden).map(maskCity);
  }
  return {
    maps: list.map((m) => ({ id: m.id, name: m.name, is_default: m.is_default })),
    map: map ? { ...map, image_url: await signedUrl(map.image_path) } : null,
    sides: sidesR.data ?? [], cities, troops, log: logRows, rev, rules,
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
      const row = { name: str(s.name, 60) || "New side", color: cleanColor(s.color), template: cleanStats(s.template), sort_order: parseInt(s.sort_order) || 0 };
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
          const { error } = await admin.from("wm_cities").update(row).eq("id", c.id);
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
          const { error } = await admin.from("wm_troops").update(row).eq("id", t.id);
          if (error) return json({ error: error.message }, 400);
        } else {
          const { data, error } = await admin.from("wm_troops").insert(row).select("id").single();
          if (error) return json({ error: error.message }, 400);
          if (t.id) ids[t.id] = (data as any).id;
        }
      }
      const delC = (p.delete_cities ?? []).filter((x: string) => x && !x.startsWith("tmp_"));
      const delT = (p.delete_troops ?? []).filter((x: string) => x && !x.startsWith("tmp_"));
      if (delC.length) await admin.from("wm_cities").delete().in("id", delC);
      if (delT.length) await admin.from("wm_troops").delete().in("id", delT);
      await log(p.map_id ?? null, p.log ?? []);
      await bump();
      return json({ ok: true, ids });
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
      const [maps, sides, cities, troops, logR] = await Promise.all([
        admin.from("wm_maps").select("*"), admin.from("wm_sides").select("*"), admin.from("wm_cities").select("*"),
        admin.from("wm_troops").select("*"), admin.from("wm_log").select("*").order("at"),
      ]);
      return json({ exported_at: new Date().toISOString(), maps: maps.data, sides: sides.data, cities: cities.data, troops: troops.data, log: logR.data });
    }
    return json({ error: "Unknown action: " + action }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
