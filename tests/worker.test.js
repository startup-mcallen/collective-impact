// Pruebas básicas: correr con `npm test` antes de hacer push.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { parseCSV, toClients, toPrograms, accessUser } from "../src/worker.js";

const CSV = 'Emprendedor,Negocio,Responsable,Estatus,Fechas de sesiones,Resumen (EN)\n"Ana, Jr.",Café,Amy,Activo,2026-11-02; 2026-12-01,"Line ""one"""\nWalk-in,,Amy,Walk-in,2026-01-27,\n';
const PROG = "Programa,Periodo,Eventos,Emprendedores,Asistentes\n1MC,Octubre 2026,1,2,75\nInnovationTX,Cohort 2,1,,\n";

function env(extra = {}) {
  return {
    ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com", ACCESS_AUD: "aud123", SHEET_CSV_URL: "https://sheet.test/pub?output=csv", CLIENTS_GID: "1", PROGRAMS_GID: "2",
    ASSETS: { fetch: async () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } }) },
    ...extra,
  };
}
// Llave RSA de prueba que hace de Cloudflare Access.
const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const pub = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid: "k1" };
const b64u = (x) => Buffer.from(x).toString("base64url");
async function jwt(claims, key = kp.privateKey) {
  const h = b64u(JSON.stringify({ alg: "RS256", kid: "k1" }));
  const p = b64u(JSON.stringify({ iss: "https://team.cloudflareaccess.com", aud: ["aud123"], email: "amy@mcallenchamber.com", exp: Math.floor(Date.now() / 1000) + 3600, ...claims }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(h + "." + p));
  return h + "." + p + "." + b64u(new Uint8Array(sig));
}
globalThis.fetch = async (u) => {
  if (String(u).includes("/cdn-cgi/access/certs")) return new Response(JSON.stringify({ keys: [pub] }));
  return new Response(String(u).includes("gid=2") ? PROG : CSV);
};
const withJwt = (req, token) => { const r = new Request(req); r.headers.set("Cf-Access-Jwt-Assertion", token); return r; };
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

test("Token de Access: válido, alterado, vencido, otra app", async () => {
  const e = env();
  const req = (t) => withJwt(new Request("https://soloamy.com/collectiveimpact/api/clients", { method: "POST" }), t);
  assert.equal(await accessUser(req(await jwt({})), e), "amy@mcallenchamber.com");
  const good = await jwt({});
  assert.equal(await accessUser(req(good.slice(0, -4) + "AAAA"), e), null);
  assert.equal(await accessUser(req(await jwt({ exp: Math.floor(Date.now() / 1000) - 10 })), e), null);
  assert.equal(await accessUser(req(await jwt({ aud: ["otra-app"] })), e), null);
  const other = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  assert.equal(await accessUser(req(await jwt({}, other.privateKey)), e), null, "firma de otra llave");
  assert.equal(await accessUser(new Request("https://soloamy.com/x"), e), null, "sin token");
});

test("Datos y status requieren sesión", async () => {
  const e = env();
  assert.equal((await worker.fetch(post("/api/clients"), e)).status, 401);
  assert.equal((await worker.fetch(new Request("https://soloamy.com/collectiveimpact/api/status"), e)).status, 401);
  const r = await worker.fetch(withJwt(post("/api/clients"), await jwt({})), e);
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

test("Lectura privada con cuenta de servicio de Google", async () => {
  const sa = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", sa.privateKey)).toString("base64");
  const pem = "-----BEGIN PRIVATE KEY-----\n" + der.match(/.{1,64}/g).join("\n") + "\n-----END PRIVATE KEY-----\n";
  const e = env({ SHEET_CSV_URL: "", GOOGLE_SA_KEY: JSON.stringify({ client_email: "ci@proj.iam.gserviceaccount.com", private_key: pem }), SHEET_ID: "SID", CLIENTS_TAB: "Untitled", PROGRAMS_TAB: "Programas" });
  const calls = [];
  const fake = async (u, init = {}) => {
    calls.push(String(u));
    if (String(u).startsWith("https://oauth2.googleapis.com/token")) {
      const jwtStr = new URLSearchParams(init.body).get("assertion");
      const [h, p, s] = jwtStr.split(".");
      const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", sa.publicKey, Buffer.from(s, "base64url"), new TextEncoder().encode(h + "." + p));
      assert.ok(ok, "firma del JWT de Google");
      assert.match(JSON.parse(Buffer.from(p, "base64url")).scope, /spreadsheets\.readonly/);
      return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }));
    }
    assert.equal(init.headers.Authorization, "Bearer tok");
    return new Response(JSON.stringify({ valueRanges: [{ values: parseCSV(CSV) }, { values: parseCSV(PROG) }] }));
  };
  const { readSheet } = await import("../src/worker.js");
  const [rows, prog] = await readSheet(e, fake);
  assert.equal(toClients(rows).length, 2);
  assert.equal(toPrograms(prog).length, 2);
  assert.ok(calls.some((u) => u.includes("/spreadsheets/SID/values:batchGet") && u.includes("Programas")));
});
