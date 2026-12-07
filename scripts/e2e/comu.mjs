/**
 * Lo común de los recorridos de punta a punta (t1…t4): abrir el navegador,
 * apuntar lo que falla, leer la hoja del Google falso. Ver README.md.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
export const { chromium, devices } = require("playwright");
/** Carpeta de trabajo: estado del Google falso y capturas. Ver arrencar.sh. */
export const S = process.env.E2E_DIR ?? `${(await import("node:os")).tmpdir()}/reparto-e2e`;
export const BASE = "http://localhost:3124";
export const troballes = [];
let n = 0;

export function estat() {
  const d = JSON.parse(fs.readFileSync(`${S}/estat.json`, "utf8"));
  return { docs: new Map(d.docs), avisos: d.avisos };
}
export function fulla(doc, titol) {
  return estat().docs.get(doc)?.find((p) => p.title === titol);
}
const CAP = ["Data","Client","Adreça","Població","Telèfon","Mides","Nº Comanda","Cost despesa Winka","Prioritat","Estat de l'entrega","Column 13","Data entrega","Comentaris/Observacions","Incidencia","_lat","_lng","_geo","_placeId","_precisio"];
export const COL = (n) => CAP.indexOf(n);
export function filaDe(doc, titol, codi) {
  const f = fulla(doc, titol);
  return f?.files.find((r) => String(r[COL("Nº Comanda")]) === codi);
}
export function nota(tipus, que) {
  troballes.push({ tipus, que });
  console.log(`   ${tipus === "BUG" ? "🐞" : tipus === "OK" ? "✓" : "·"} ${que}`);
}
export async function obrir(dispositiu = "iPhone 13") {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices[dispositiu], locale: "es-ES", timezoneId: "Europe/Madrid" });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") nota("CONSOLA", m.text().slice(0, 300)); });
  page.on("pageerror", (e) => nota("BUG", `Error de pantalla: ${e.message.slice(0, 300)}`));
  page.on("response", async (r) => {
    if (r.status() >= 400 && r.url().startsWith(BASE)) {
      let cos = ""; try { cos = (await r.text()).slice(0, 200); } catch {}
      nota("HTTP", `${r.request().method()} ${r.url().replace(BASE, "")} → ${r.status()} ${cos}`);
    }
  });
  return { browser, ctx, page };
}
export async function pas(page, nom, fn) {
  n++;
  console.log(`\n${String(n).padStart(2, "0")}. ${nom}`);
  try { await fn(); }
  catch (e) { nota("FALLA", `${nom}: ${String(e.message).split("\n")[0].slice(0, 250)}`); }
  await page.screenshot({ path: `${S}/captures/${String(n).padStart(2, "0")}-${nom.replace(/[^a-z0-9]+/gi, "_").slice(0, 40)}.png` }).catch(() => {});
}
/** La tarjeta de una parada, por el nombre del cliente. */
export function targeta(page, client) {
  return page.locator("div", { has: page.getByText(client, { exact: true }) })
    .filter({ has: page.getByRole("button", { name: /Entregat|Treure com entregada|Incidència/ }) }).last();
}
export async function esperaSync(page, ms = 2500) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(ms);
}
/** El aviso de comandas sin cerrar sale al abrir la app: se aparta. */
export async function tancarAvisos(page) {
  const b = page.getByRole("button", { name: "Ara no" });
  if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(400); }
}
/** Los nombres de las paradas, en el orden de la pantalla. */
export async function ordre(page, noms) {
  const pos = [];
  for (const n of noms) {
    const box = await page.getByText(n, { exact: true }).first().boundingBox().catch(() => null);
    pos.push([n, box ? box.y : Infinity]);
  }
  return pos.sort((a, b) => a[1] - b[1]).map((x) => x[0]);
}
/** Vuelve a la pantalla principal, limpia. */
export async function inici(page) {
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await esperaSync(page, 1500);
  await tancarAvisos(page);
}
export async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByLabel("Código de transportista").fill("sergi");
  await page.getByLabel("PIN", { exact: true }).fill("4821");
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(`${BASE}/`, { timeout: 20000 });
  await esperaSync(page);
}
export function resum() {
  const per = (t) => troballes.filter((x) => x.tipus === t);
  console.log(`\n===== RESUM: ${per("BUG").length} bugs, ${per("FALLA").length} passos fallats, ${per("HTTP").length} HTTP≥400, ${per("CONSOLA").length} errors de consola`);
  for (const t of ["BUG", "FALLA", "HTTP", "CONSOLA"]) for (const x of per(t)) console.log(` [${t}] ${x.que}`);
}
