// Collective Impact CRM · Cloudflare Worker
// - Cloudflare Access protege soloamy.com/collectiveimpact: solo entran los correos autorizados con un código por correo.
// - El Worker revisa la firma del token de Access (Cf-Access-Jwt-Assertion) antes de dar datos.
// - Sirve el dashboard estático en /collectiveimpact/ con headers de seguridad.
// - /api/clients lee el Google Sheet del lado del servidor; el link del Sheet nunca llega al navegador.

const BASE = "/collectiveimpact";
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
    if (path === BASE + "/api/clients") return handleClients(request, env);
    if (path === BASE + "/api/status") return handleStatus(request, env);

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    return out;
  },
};

// ---------- Cloudflare Access ----------

const enc = new TextEncoder();
const b64urlDecode = (str) => {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
let certCache = { at: 0, keys: null };

async function accessKeys(env, fetcher = fetch) {
  if (certCache.keys && Date.now() - certCache.at < 3600 * 1000) return certCache.keys;
  const r = await fetcher("https://" + env.ACCESS_TEAM_DOMAIN + "/cdn-cgi/access/certs");
  if (!r.ok) throw new Error("certs_unreachable");
  certCache = { at: Date.now(), keys: (await r.json()).keys || [] };
  return certCache.keys;
}

// Devuelve el correo de la persona si el token de Access es válido; si no, null.
export async function accessUser(request, env, fetcher = fetch, now = Date.now()) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion") || "";
  const parts = token.split(".");
  if (parts.length !== 3 || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
    const jwk = (await accessKeys(env, fetcher)).find((k) => k.kid === head.kid);
    if (!jwk || head.alg !== "RS256") return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlDecode(parts[2]), enc.encode(parts[0] + "." + parts[1]));
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!ok || !aud.includes(env.ACCESS_AUD) || claims.iss !== "https://" + env.ACCESS_TEAM_DOMAIN) return null;
    if (!claims.exp || claims.exp * 1000 < now) return null;
    return claims.email || "ok";
  } catch (_) {
    return null;
  }
}

// ---------- datos ----------

async function handleClients(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!env.SHEET_CSV_URL) return json({ error: "not_configured" }, 500);
  const user = await accessUser(request, env);
  if (!user) return json({ error: "session_expired" }, 401);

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

  return json({ owners, clients, programs, sheetEditUrl, user, updatedAt: new Date().toISOString() });
}

// Diagnóstico sin datos, solo con sesión iniciada.
async function handleStatus(request, env) {
  if (!(await accessUser(request, env))) return json({ error: "session_expired" }, 401);
  const out = { access: true, sheetSet: !!env.SHEET_CSV_URL, sheetOk: false, programsOk: false };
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
