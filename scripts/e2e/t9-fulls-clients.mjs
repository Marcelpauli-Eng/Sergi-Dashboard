/**
 * El full de un cliente desde la pantalla: crearlo, apuntar una comanda en
 * su bossa, y lo que se ve cuando Google dice que no (sin espacio, API de
 * Drive sin activar), con la salida de pegar el enlace de uno hecho a mano.
 *
 *   scripts/e2e/arrencar.sh && node scripts/e2e/t9-fulls-clients.mjs
 */
import fs from "node:fs";
import { obrir, pas, login, esperaSync, nota, estat, resum, tancarAvisos, inici, S, BASE } from "./comu.mjs";

const COMPTE = "proves@exemple.iam.gserviceaccount.com";
const MANUAL = "doc-manual-sense-espai-1234567890ab";
const { browser, page } = await obrir();
await login(page);
await tancarAvisos(page);

/** El archivo de estado del Google falso, para leerlo y tocarlo. */
function cru() {
  return JSON.parse(fs.readFileSync(`${S}/estat.json`, "utf8"));
}
function tocar(fn) {
  const d = cru();
  fn(d);
  fs.writeFileSync(`${S}/estat.json`, JSON.stringify(d));
}
const fitxers = () => new Map(cru().drive?.fitxers ?? []);
const clients = () => estat().docs.get("doc-privat").find((p) => p.title === "Clients").files;
const hDe = (nom) => String(clients().find((r) => r[1] === nom)?.[7] ?? "");
const mes = () => estat().docs.get("doc-oficina").filter((p) => /\d{2}$/.test(p.title)).at(-1).title;

async function obrirFacturacio() {
  await inici(page);
  await page.getByRole("button", { name: "Ajustos" }).first().click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /Dades d'emissor i client/ }).first().click();
  await page.waitForTimeout(2000);
}
/** La ficha de un cliente en Dades de facturació, por su nombre (el título, con o sin «per defecte»). */
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const fitxa = (nom) =>
  page.locator("div.soft-card").filter({ has: page.locator("p.font-semibold", { hasText: new RegExp(`^${esc(nom)}(per defecte)?$`) }) }).last();

async function afegirClient(nom, codi) {
  await obrirFacturacio();
  // Sin emisor no se puede desar nada: el escenario no trae el suyo.
  const emissor = page.getByLabel("Nom o raó social").first();
  if ((await emissor.inputValue()) === "") await emissor.fill("Transports Sergi");
  await page.getByRole("button", { name: "Afegir client" }).click();
  const f = page.locator("div.soft-card").filter({ hasText: /^Client \d/ }).last();
  await f.getByLabel("Nom o raó social").fill(nom);
  await fitxa(nom).getByLabel("Codi de client").fill(codi);
  const avis = await fitxa(nom).getByText(/Desa el client/).isVisible().catch(() => false);
  if (!avis) nota("BUG", "un client sense desar no diu que s'ha de desar abans de crear-li el full");
  else nota("OK", "sense desar: diu que s'ha de desar primer");
  await page.getByRole("button", { name: "Desar" }).click();
  await page.waitForTimeout(2500);
}

await pas(page, "els clients amb full ja el tenen a la vista", async () => {
  await obrirFacturacio();
  for (const nom of ["Bricomuebles", "GREEN PVC 2010 SL"]) {
    const a = fitxa(nom).getByRole("link", { name: "Obrir el seu full" });
    if (!(await a.isVisible().catch(() => false))) nota("BUG", `${nom}: no surt «Obrir el seu full»`);
    else nota("OK", `${nom}: ${await a.getAttribute("href")}`);
  }
  const ample = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (ample > 0) nota("BUG", `la pantalla es mou de costat (${ample}px de més)`);
});

await pas(page, "client nou: desar-lo i crear-li el full", async () => {
  await afegirClient("CLIENT E2E, SL", "0042");
  await obrirFacturacio();
  const f = fitxa("CLIENT E2E, SL");
  await f.getByRole("button", { name: "Crear-li un full" }).click();
  await f.getByLabel("Comparteix-lo amb (correus)").fill("oficina@exemple.com, Client@Exemple.com");
  // Doble toc: el segundo no puede crear otro.
  const boto = f.getByRole("button", { name: "Crear el full" });
  await boto.click();
  await boto.click({ timeout: 500 }).catch(() => {});
  await f.getByText(/Fet: full creat/).waitFor({ timeout: 15000 });
  const href = await f.getByRole("link", { name: "Obrir el seu full" }).getAttribute("href");
  const id = href.match(/\/d\/([^/]+)/)?.[1];
  const fx = fitxers();
  if (fx.size !== 1) nota("BUG", `s'han creat ${fx.size} documents (doble toc?)`);
  const doc = estat().docs.get(id);
  if (!doc) { nota("BUG", "el document no existeix"); return; }
  if (doc.map((p) => p.title).join() !== mes()) nota("BUG", `pestanyes del full nou: ${doc.map((p) => p.title)}`);
  else nota("OK", `full nou amb la pestanya ${mes()}`);
  const cap = estat().docs.get("doc-oficina").find((p) => p.title === mes()).files.find((r) => r.includes("Nº Comanda"));
  if (JSON.stringify(doc[0].files[0]) !== JSON.stringify(cap)) nota("BUG", "els títols no són els del full principal");
  else nota("OK", "mateixos títols que el full principal");
  const permisos = fx.get(id)?.permisos ?? [];
  if (permisos.map((p) => `${p.rol}:${p.correu}`).join() !== "writer:oficina@exemple.com,writer:client@exemple.com") {
    nota("BUG", `compartit amb ${JSON.stringify(permisos)}`);
  } else nota("OK", "compartit com a Editor amb els dos correus");
  if (hDe("CLIENT E2E, SL") !== href) nota("BUG", `la H diu ${hDe("CLIENT E2E, SL")}`);
  else nota("OK", "apuntat a la columna H");
});

await pas(page, "una comanda a la bossa del client nou cau al seu full", async () => {
  await inici(page);
  await esperaSync(page, 2500);
  await page.goto(`${BASE}/nova-comanda`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const sel = page.getByLabel("A quin full s'afegeix");
  const opcions = await sel.locator("option").allTextContents();
  if (!opcions.includes("CLIENT E2E, SL")) { nota("BUG", `la bossa nova no surt per triar: ${opcions}`); return; }
  await sel.selectOption({ label: "CLIENT E2E, SL" });
  await page.locator("#comanda").fill("E2E-1");
  await page.getByRole("button", { name: "Crear comanda" }).click();
  await page.waitForTimeout(3500);
  const [id] = [...fitxers().keys()];
  const fila = estat().docs.get(id)?.[0]?.files?.find((r) => String(r[6]) === "E2E-1");
  if (!fila) nota("BUG", "la comanda no és al full del client");
  else nota("OK", "comanda E2E-1 al full del client");
  const alPrincipal = estat().docs.get("doc-oficina").some((p) => p.files.some((r) => String(r[6]) === "E2E-1"));
  if (alPrincipal) nota("BUG", "la comanda també ha caigut al full principal");
});

await pas(page, "sense espai a Drive: ho diu, no crea res, i es pot enganxar un full fet a mà", async () => {
  await afegirClient("SENSE ESPAI", "0099");
  tocar((d) => {
    d.drive.fallada = "quota";
    const cap = d.docs.find(([id]) => id === "doc-oficina")[1].find((p) => p.title === mes()).files.find((r) => r.includes("Nº Comanda"));
    d.docs.push([MANUAL, [{ sheetId: 77, title: mes(), index: 0, files: [cap, ["", "MANUAL", "", "", "", "", "M-1"]], congelades: 1, formats: [], desplegables: [], taules: [] }]]);
  });
  await obrirFacturacio();
  const f = fitxa("SENSE ESPAI");
  await f.getByRole("button", { name: "Crear-li un full" }).click();
  await f.getByLabel("Comparteix-lo amb (correus)").fill("oficina@exemple.com");
  await f.getByRole("button", { name: "Crear el full" }).click();
  const alerta = f.getByRole("alert");
  await alerta.waitFor({ timeout: 15000 });
  const text = await alerta.innerText();
  if (!/no té espai a Drive/.test(text) || !text.includes(COMPTE)) nota("BUG", `missatge: ${text}`);
  else nota("OK", `diu: ${text.slice(0, 110)}…`);
  if (fitxers().size !== 1) nota("BUG", "ha quedat un full a mitges");
  if (hDe("SENSE ESPAI") !== "") nota("BUG", "la H no és buida");
  await f.getByRole("button", { name: "Ja en té un" }).click();
  await f.getByLabel("Enllaç del seu full").fill(`https://docs.google.com/spreadsheets/u/0/d/${MANUAL}/edit#gid=77`);
  await f.getByRole("button", { name: "Enllaçar" }).click();
  await f.getByText(/Fet: full enllaçat/).waitFor({ timeout: 15000 });
  if (!hDe("SENSE ESPAI").includes(MANUAL)) nota("BUG", `la H diu ${hDe("SENSE ESPAI")}`);
  else nota("OK", "enllaçat el full fet a mà");
});

await pas(page, "les comandes del full enllaçat surten a l'app", async () => {
  await inici(page);
  await esperaSync(page, 2500);
  await page.goto(`${BASE}/nova-comanda`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const opcions = await page.getByLabel("A quin full s'afegeix").locator("option").allTextContents();
  if (!opcions.includes("SENSE ESPAI")) nota("BUG", `la bossa enllaçada no surt: ${opcions}`);
  else nota("OK", `bosses: ${opcions.join(" · ")}`);
  const r = await page.evaluate(async () => (await fetch("/api/manifest")).json().catch(() => null));
  const total = JSON.stringify(r ?? {});
  if (!total.includes("M-1")) nota("BUG", "la comanda M-1 del full enllaçat no surt al manifest");
  else nota("OK", "la comanda M-1 del full enllaçat surt");
});

await pas(page, "treure el full i, amb la API de Drive desactivada, l'enllaç per activar-la es pot tocar", async () => {
  await obrirFacturacio();
  const f = fitxa("SENSE ESPAI");
  await f.getByRole("button", { name: "Treure" }).click();
  await f.getByRole("button", { name: "Sí, treure-li" }).click();
  await f.getByText(/ja no té full/).waitFor({ timeout: 15000 });
  if (hDe("SENSE ESPAI") !== "") nota("BUG", "la H no s'ha buidat");
  if (!estat().docs.get(MANUAL)) nota("BUG", "s'ha esborrat el document en treure'l");
  else nota("OK", "tret; el document es queda");
  tocar((d) => { d.drive.fallada = "desactivada"; });
  await f.getByRole("button", { name: "Crear-li un full" }).click();
  await f.getByRole("button", { name: "Crear el full" }).click();
  const alerta = f.getByRole("alert");
  await alerta.waitFor({ timeout: 15000 });
  const enllac = alerta.getByRole("link");
  const href = await enllac.first().getAttribute("href").catch(() => null);
  if (!href?.startsWith("https://console.developers.google.com/apis/api/drive.googleapis.com")) {
    nota("BUG", `no hi ha enllaç per activar la API: ${await alerta.innerText()}`);
  } else nota("OK", `enllaç per activar: ${href}`);
  tocar((d) => { d.drive.fallada = null; });
});

await pas(page, "sense errors a la consola ni a Google", async () => {
  for (const a of estat().avisos) nota("BUG", `La fulla marcaria ${a.pestanya}!${a.cela} = ${JSON.stringify(a.valor)}: ${a.motiu}`);
});

resum();
await browser.close();
