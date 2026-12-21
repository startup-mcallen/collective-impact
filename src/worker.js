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
  if (!env.GOOGLE_SA_KEY && !env.SHEET_CSV_URL) return json({ error: "not_configured" }, 500);
  const user = await accessUser(request, env);
  if (!user) return json({ error: "session_expired" }, 401);

  let rows, progRows;
  try {
    [rows, progRows] = await readSheet(env);
  } catch (e) {
    return json({ error: "sheet_unreachable" }, 502);
  }
  const clients = toClients(rows);
  const programs = progRows ? toPrograms(progRows) : [];
  const owners = String(env.OWNERS || "Amy,Jorge").split(",").map((s) => s.trim()).filter(Boolean);
  const sheetEditUrl = /^https:\/\/docs\.google\.com\//.test(env.SHEET_EDIT_URL || "") ? env.SHEET_EDIT_URL : "";

  return json({ owners, clients, programs, sheetEditUrl, user, updatedAt: new Date().toISOString() });
}

// Diagnóstico sin datos, solo con sesión iniciada.
async function handleStatus(request, env) {
  if (!(await accessUser(request, env))) return json({ error: "session_expired" }, 401);
  const out = { access: true, mode: env.GOOGLE_SA_KEY ? "sheets_api" : "csv", sheetOk: false, programsOk: false };
  try {
    const [rows, prog] = await readSheet(env);
    out.sheetOk = /emprendedor|entrepreneur/i.test((rows[0] || []).join(","));
    out.columns = (rows[0] || []).length;
    out.programsOk = !!prog && /programa|program/i.test((prog[0] || []).join(","));
  } catch (e) {
    out.error = String((e && e.message) || e);
  }
  return json(out);
}

// ---------- lectura del Google Sheet ----------
// Modo privado: cuenta de servicio de Google (secreto GOOGLE_SA_KEY) con permiso de solo lectura al Sheet.
// Modo anterior: CSV publicado (SHEET_CSV_URL). Se usa solo si no hay cuenta de servicio.

export async function readSheet(env, fetcher = fetch) {
  if (env.GOOGLE_SA_KEY) {
    const token = await googleToken(env, fetcher);
    const ranges = [env.CLIENTS_TAB || "Untitled"].concat(env.PROGRAMS_TAB ? [env.PROGRAMS_TAB] : []);
    const qs = ranges.map((r) => "ranges=" + encodeURIComponent("'" + r.replace(/'/g, "''") + "'")).join("&");
    const r = await fetcher("https://sheets.googleapis.com/v4/spreadsheets/" + env.SHEET_ID + "/values:batchGet?" + qs, {
      headers: { Authorization: "Bearer " + token },
    });
    if (!r.ok) throw new Error("sheets_api_" + r.status);
    const vr = (await r.json()).valueRanges || [];
    return [(vr[0] && vr[0].values) || [], env.PROGRAMS_TAB ? (vr[1] && vr[1].values) || [] : null];
  }
  const tabUrl = (gid) => (gid ? env.SHEET_CSV_URL + (env.SHEET_CSV_URL.includes("?") ? "&" : "?") + "gid=" + gid + "&single=true" : env.SHEET_CSV_URL);
  const get = (u) => fetcher(u, { cf: { cacheTtl: 30, cacheEverything: true } });
  const [sheet, prog] = await Promise.all([get(tabUrl(env.CLIENTS_GID)), env.PROGRAMS_GID ? get(tabUrl(env.PROGRAMS_GID)) : Promise.resolve(null)]);
  if (!sheet.ok) throw new Error("csv_" + sheet.status);
  return [parseCSV(await sheet.text()), prog && prog.ok ? parseCSV(await prog.text()) : null];
}

let gTok = { value: "", exp: 0 };
const b64urlStr = (str) => btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function googleToken(env, fetcher) {
  if (gTok.value && gTok.exp - 60000 > Date.now()) return gTok.value;
  const sa = JSON.parse(env.GOOGLE_SA_KEY);
  const now = Math.floor(Date.now() / 1000);
  const head = b64urlStr(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64urlStr(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + claims));
  const jwt = head + "." + claims + "." + btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const r = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + jwt,
  });
  if (!r.ok) throw new Error("google_token_" + r.status);
  const j = await r.json();
  gTok = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return gTok.value;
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
