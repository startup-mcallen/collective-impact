// Collective Impact CRM · Cloudflare Worker
// - Sirve el dashboard estático en /collectiveimpact/
// - /collectiveimpact/api/clients valida el PIN y lee el Google Sheet del lado del servidor,
//   así el link del Sheet nunca llega al navegador.

const BASE = "/collectiveimpact";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === BASE) {
      return Response.redirect(url.origin + BASE + "/", 301);
    }
    if (path === BASE + "/api/clients") {
      return handleClients(request, env);
    }
    if (path === BASE + "/api/status") {
      return handleStatus(env);
    }
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set("X-Robots-Tag", "noindex, nofollow");
    return out;
  },
};

// Diagnóstico sin datos: dice si el PIN y el Sheet están configurados y si el Sheet responde.
async function handleStatus(env) {
  const out = { pinSet: !!env.PIN, sheetSet: !!env.SHEET_CSV_URL, sheetOk: false, programsOk: false };
  if (env.SHEET_CSV_URL) {
    const tab = (gid) => env.SHEET_CSV_URL + (env.SHEET_CSV_URL.includes("?") ? "&" : "?") + "gid=" + gid + "&single=true";
    try {
      const r = await fetch(env.CLIENTS_GID ? tab(env.CLIENTS_GID) : env.SHEET_CSV_URL);
      const txt = r.ok ? await r.text() : "";
      out.sheetOk = r.ok && /emprendedor|entrepreneur/i.test(txt.slice(0, 300));
      out.columns = (txt.split(/\r?\n/)[0] || "").split(",").length;
      out.hasSummary = /resumen|summary/i.test(txt.split(/\r?\n/)[0] || "");
      out.sheetStatus = r.status;
      if (env.PROGRAMS_GID) {
        const p = await fetch(tab(env.PROGRAMS_GID));
        out.programsOk = p.ok && /programa|program/i.test((await p.text()).slice(0, 200));
      }
    } catch (e) {
      out.error = String(e && e.message || e);
    }
  }
  return json(out);
}

async function handleClients(request, env) {
  if (request.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }
  if (!env.PIN || !env.SHEET_CSV_URL) {
    return json({ error: "not_configured" }, 500);
  }

  let pin = "";
  try {
    const body = await request.json();
    pin = String(body.pin || "").trim();
  } catch (_) {}

  if (!(await sameSecret(pin, String(env.PIN).trim()))) {
    // Pequeña pausa para frenar intentos repetidos.
    await new Promise((r) => setTimeout(r, 900));
    return json({ error: "bad_pin" }, 401);
  }

  const tabUrl = (gid) => (gid ? env.SHEET_CSV_URL + (env.SHEET_CSV_URL.includes("?") ? "&" : "?") + "gid=" + gid + "&single=true" : env.SHEET_CSV_URL);
  const get = (url) => fetch(url, { cf: { cacheTtl: 30, cacheEverything: true } });
  const [sheet, progSheet] = await Promise.all([
    get(tabUrl(env.CLIENTS_GID)),
    env.PROGRAMS_GID ? get(tabUrl(env.PROGRAMS_GID)) : Promise.resolve(null),
  ]);
  if (!sheet.ok) {
    return json({ error: "sheet_unreachable" }, 502);
  }
  const clients = toClients(parseCSV(await sheet.text()));
  const programs = progSheet && progSheet.ok ? toPrograms(parseCSV(await progSheet.text())) : [];
  const owners = String(env.OWNERS || "Amy,Jorge").split(",").map((s) => s.trim()).filter(Boolean);

  return json({ owners, clients, programs, updatedAt: new Date().toISOString() });
}

// ---------- helpers ----------

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

async function sameSecret(a, b) {
  const enc = new TextEncoder();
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
