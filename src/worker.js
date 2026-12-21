// Collective Impact CRM · Cloudflare Worker
// - Sirve el dashboard estático en /collectiveimpact/ con headers de seguridad.
// - /api/session cambia el PIN por una sesión firmada de 12 horas (el PIN no se guarda en el navegador).
// - /api/clients lee el Google Sheet del lado del servidor; el link del Sheet nunca llega al navegador.
// - Límite de intentos de PIN por IP (binding PIN_LIMITER en wrangler.toml).

const BASE = "/collectiveimpact";
const SESSION_HOURS = 12;

const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' https://static.cloudflareinsights.com",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self' https://cloudflareinsights.com",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; "),
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Robots-Tag": "noindex, nofollow",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === BASE) {
      return Response.redirect(url.origin + BASE + "/", 301);
    }
    if (path === BASE + "/api/session") return handleSession(request, env);
    if (path === BASE + "/api/clients") return handleClients(request, env);
    if (path === BASE + "/api/status") return handleStatus(request, env);

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    return out;
  },
};

// ---------- sesión ----------

const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmacKey(env) {
  // La llave sale del PIN: si cambias el PIN, todas las sesiones abiertas se cierran.
  return crypto.subtle.importKey("raw", enc.encode("ci-session:" + String(env.PIN).trim()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

export async function makeToken(env, now = Date.now()) {
  const exp = String(now + SESSION_HOURS * 3600 * 1000);
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env), enc.encode(exp));
  return exp + "." + b64url(sig);
}

export async function checkToken(env, token, now = Date.now()) {
  const [exp, sig] = String(token || "").split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || +exp < now) return false;
  const good = b64url(await crypto.subtle.sign("HMAC", await hmacKey(env), enc.encode(exp)));
  return sameSecret(sig, good);
}

async function bodyOf(request) {
  try { return await request.json(); } catch (_) { return {}; }
}

async function authorized(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  return env.PIN && (await checkToken(env, token));
}

async function handleSession(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!env.PIN) return json({ error: "not_configured" }, 500);

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (env.PIN_LIMITER) {
    const { success } = await env.PIN_LIMITER.limit({ key: "pin:" + ip });
    if (!success) return json({ error: "too_many_attempts" }, 429);
  }

  const body = await bodyOf(request);
  const pin = String(body.pin || "").trim();
  if (!(await sameSecret(pin, String(env.PIN).trim()))) {
    await new Promise((r) => setTimeout(r, 900));
    return json({ error: "bad_pin" }, 401);
  }
  return json({ token: await makeToken(env), hours: SESSION_HOURS });
}

// ---------- datos ----------

async function handleClients(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!env.PIN || !env.SHEET_CSV_URL) return json({ error: "not_configured" }, 500);
  if (!(await authorized(request, env))) return json({ error: "session_expired" }, 401);

  const tabUrl = (gid) => (gid ? env.SHEET_CSV_URL + (env.SHEET_CSV_URL.includes("?") ? "&" : "?") + "gid=" + gid + "&single=true" : env.SHEET_CSV_URL);
  const get = (u) => fetch(u, { cf: { cacheTtl: 30, cacheEverything: true } });
  const [sheet, progSheet] = await Promise.all([
    get(tabUrl(env.CLIENTS_GID)),
    env.PROGRAMS_GID ? get(tabUrl(env.PROGRAMS_GID)) : Promise.resolve(null),
  ]);
  if (!sheet.ok) return json({ error: "sheet_unreachable" }, 502);

  const clients = toClients(parseCSV(await sheet.text()));
  const programs = progSheet && progSheet.ok ? toPrograms(parseCSV(await progSheet.text())) : [];
  const owners = String(env.OWNERS || "Amy,Jorge").split(",").map((s) => s.trim()).filter(Boolean);
  const sheetEditUrl = /^https:\/\/docs\.google\.com\//.test(env.SHEET_EDIT_URL || "") ? env.SHEET_EDIT_URL : "";

  return json({ owners, clients, programs, sheetEditUrl, updatedAt: new Date().toISOString() });
}

// Diagnóstico sin datos, solo con sesión iniciada.
async function handleStatus(request, env) {
  if (!(await authorized(request, env))) return json({ error: "session_expired" }, 401);
  const out = { pinSet: !!env.PIN, sheetSet: !!env.SHEET_CSV_URL, sheetOk: false, programsOk: false, limiter: !!env.PIN_LIMITER };
  if (env.SHEET_CSV_URL) {
    const tab = (gid) => env.SHEET_CSV_URL + (env.SHEET_CSV_URL.includes("?") ? "&" : "?") + "gid=" + gid + "&single=true";
    try {
      const r = await fetch(env.CLIENTS_GID ? tab(env.CLIENTS_GID) : env.SHEET_CSV_URL);
      const txt = r.ok ? await r.text() : "";
      out.sheetOk = r.ok && /emprendedor|entrepreneur/i.test(txt.slice(0, 300));
      out.columns = (txt.split(/\r?\n/)[0] || "").split(",").length;
      if (env.PROGRAMS_GID) {
        const pr = await fetch(tab(env.PROGRAMS_GID));
        out.programsOk = pr.ok && /programa|program/i.test((await pr.text()).slice(0, 200));
      }
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
  }
  return json(out);
}

// ---------- helpers ----------

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function sameSecret(a, b) {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(String(b))),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// CSV simple con soporte de comillas, comas y saltos de línea dentro de celdas.
export function parseCSV(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

const norm = (s) =>
  String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

// Acepta encabezados en español o inglés.
const FIELDS = {
  entrepreneur: ["emprendedor", "emprendedora", "entrepreneur", "founder", "nombre", "name"],
  business: ["negocio", "empresa", "business", "company"],
  owner: ["responsable", "owner", "asignado", "acargode", "quienloatiende"],
  stage: ["etapa", "stage"],
  status: ["estatus", "status", "estado"],
  industry: ["industria", "industry", "sector"],
  program: ["programa", "program", "fuente", "source"],
  nextStep: ["proximopaso", "nextstep", "siguientepaso"],
  followUp: ["proximoseguimiento", "fechaseguimiento", "followup", "followupdate", "seguimiento"],
  lastContact: ["ultimocontacto", "lastcontact"],
  naics: ["naics", "naicscode", "codigonaics"],
  summary: ["resumen", "summary", "notas", "notes"],
  firstContact: ["primerainteraccion", "primercontacto", "firstcontact", "firstinteraction"],
  summaryEn: ["resumenen", "summaryen"],
  about: ["sobrelaempresa", "acercadelaempresa", "empresa"],
  aboutEn: ["aboutthecompanyen", "aboutthecompany", "abouten", "about"],
  sessions: ["fechasdesesiones", "fechas", "sessiondates", "sesiones"],
};

export function toClients(rows) {
  if (!rows.length) return [];
  const header = rows[0].map(norm);
  const idx = {};
  for (const [key, names] of Object.entries(FIELDS)) {
    idx[key] = header.findIndex((h) => names.includes(h));
  }
  return rows.slice(1).map((r) => {
    const o = {};
    for (const key of Object.keys(FIELDS)) {
      o[key] = idx[key] >= 0 ? String(r[idx[key]] || "").trim() : "";
    }
    return o;
  }).filter((c) => c.entrepreneur || c.business);
}

// Pestaña "Programas": Programa, Periodo, Eventos, Emprendedores, Asistentes, Notas
const PROGRAM_FIELDS = {
  program: ["programa", "program"],
  period: ["periodo", "period", "edicion", "cohorte", "cohort"],
  events: ["eventos", "events", "sesiones", "sessions", "cohortes", "cohorts"],
  founders: ["emprendedores", "entrepreneurs", "participantes", "participants", "speakers", "presentadores"],
  attendees: ["asistentes", "attendees"],
  notes: ["notas", "notes"],
};

export function toPrograms(rows) {
  if (!rows.length) return [];
  const header = rows[0].map(norm);
  const idx = {};
  for (const [key, names] of Object.entries(PROGRAM_FIELDS)) {
    idx[key] = header.findIndex((h) => names.includes(h));
  }
  const num = (v) => {
    const n = parseFloat(String(v || "").replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  return rows.slice(1).map((r) => ({
    program: idx.program >= 0 ? String(r[idx.program] || "").trim() : "",
    period: idx.period >= 0 ? String(r[idx.period] || "").trim() : "",
    events: idx.events >= 0 ? num(r[idx.events]) : null,
    founders: idx.founders >= 0 ? num(r[idx.founders]) : null,
    attendees: idx.attendees >= 0 ? num(r[idx.attendees]) : null,
  })).filter((p) => p.program);
}
