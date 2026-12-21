// Pruebas básicas: correr con `npm test` antes de hacer push.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { parseCSV, toClients, toPrograms, makeToken, checkToken } from "../src/worker.js";

const CSV = 'Emprendedor,Negocio,Responsable,Estatus,Fechas de sesiones,Resumen (EN)\n"Ana, Jr.",Café,Amy,Activo,2026-11-02; 2026-12-01,"Line ""one"""\nWalk-in,,Amy,Walk-in,2026-01-27,\n';
const PROG = "Programa,Periodo,Eventos,Emprendedores,Asistentes\n1MC,Octubre 2026,1,2,75\nInnovationTX,Cohort 2,1,,\n";

function env(extra = {}) {
  return {
    PIN: "246810", SHEET_CSV_URL: "https://sheet.test/pub?output=csv", CLIENTS_GID: "1", PROGRAMS_GID: "2",
    ASSETS: { fetch: async () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } }) },
    ...extra,
  };
}
globalThis.fetch = async (u) => new Response(String(u).includes("gid=2") ? PROG : CSV);
const post = (path, body, headers = {}) => new Request("https://soloamy.com/collectiveimpact" + path, { method: "POST", body: JSON.stringify(body || {}), headers });

test("CSV con comas y comillas", () => {
  const c = toClients(parseCSV(CSV));
  assert.equal(c.length, 2);
  assert.equal(c[0].entrepreneur, "Ana, Jr.");
  assert.equal(c[0].sessions, "2026-11-02; 2026-12-01");
  assert.equal(c[0].summaryEn, 'Line "one"');
});

test("Programas con celdas vacías", () => {
  const p = toPrograms(parseCSV(PROG));
  assert.deepEqual(p.map((x) => x.founders), [2, null]);
});

test("Token válido, alterado y vencido", async () => {
  const e = env();
  const tok = await makeToken(e);
  assert.equal(await checkToken(e, tok), true);
  assert.equal(await checkToken(e, tok.slice(0, -2) + "xx"), false);
  assert.equal(await checkToken(e, await makeToken(e, Date.now() - 13 * 3600 * 1000)), false);
  assert.equal(await checkToken(env({ PIN: "999999" }), tok), false, "cambiar el PIN cierra las sesiones");
});

test("PIN incorrecto da 401 y el correcto da token", async () => {
  const bad = await worker.fetch(post("/api/session", { pin: "000000" }), env());
  assert.equal(bad.status, 401);
  const ok = await worker.fetch(post("/api/session", { pin: " 246810 " }), env());
  assert.equal(ok.status, 200);
  assert.ok((await ok.json()).token);
});

test("Límite de intentos devuelve 429", async () => {
  const limited = env({ PIN_LIMITER: { limit: async () => ({ success: false }) } });
  const r = await worker.fetch(post("/api/session", { pin: "246810" }), limited);
  assert.equal(r.status, 429);
});

test("Datos y status requieren sesión", async () => {
  const e = env();
  assert.equal((await worker.fetch(post("/api/clients"), e)).status, 401);
  assert.equal((await worker.fetch(new Request("https://soloamy.com/collectiveimpact/api/status"), e)).status, 401);
  const tok = await makeToken(e);
  const r = await worker.fetch(post("/api/clients", {}, { Authorization: "Bearer " + tok }), e);
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.equal(data.clients.length, 2);
  assert.equal(data.programs.length, 2);
});

test("La página lleva headers de seguridad", async () => {
  const r = await worker.fetch(new Request("https://soloamy.com/collectiveimpact/"), env());
  assert.match(r.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  assert.equal(r.headers.get("X-Frame-Options"), "DENY");
  assert.equal(r.headers.get("X-Content-Type-Options"), "nosniff");
});
