/**
 * Cambiar de mes y volver, y comparar lo que enseña la app con la hoja.
 *
 *   E2E_LENT="NOV 26" scripts/e2e/arrencar.sh && node scripts/e2e/t8-canvis-de-mes.mjs
 *
 * Con E2E_LENT, las lecturas de NOV 26 tardan 3 s: así la respuesta de
 * noviembre llega DESPUÉS que la de diciembre aunque se haya pedido antes.
 */
import { obrir, pas, login, targeta, esperaSync, nota, COL, estat, resum, tancarAvisos, inici, BASE } from "./comu.mjs";
const { browser, ctx, page } = await obrir();
await login(page); await tancarAvisos(page);

const DOCS = { Winkaplast: "doc-oficina", Bricomuebles: "doc-brico", "GREEN PVC 2010 SL": "doc-green" };
const MES_ACTUAL = "DIC 26", MES_ABANS = "NOV 26";

async function triarMes(mes, esperar = true) {
  await page.getByRole("button", { name: "Menú" }).click();
  await page.getByRole("button", { name: mes, exact: true }).click({ timeout: 8000 });
  if (esperar) await carregat();
}
/** Fins que arriben les dades del mes triat (fora el "Carregant…"). */
async function carregat() {
  await page.getByText(/^Carregant /).first().waitFor({ state: "detached", timeout: 30000 }).catch(() => {});
  await esperaSync(page, 1500);
  // Al mes en curs hi ha ROSA sense tancar: l'avís surt un cop per sessió.
  await tancarAvisos(page);
}
/** Espera fins que `cond` es compleixi a la fulla (o es cansa). */
async function finsQue(cond, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (cond()) return true; await page.waitForTimeout(500); }
  return false;
}
/** El mes que diu la capçalera. */
async function mesCapcalera() {
  const t = await page.locator("header, body").first().innerText();
  return t.match(/(GEN|FEB|MAR|ABR|MAI|JUNY|JUL|AGO|SET|OCT|NOV|DIC|DES) \d\d/)?.[0] ?? "?";
}
/** Les comandes de la fulla, d'un document i un mes. */
function filesDe(doc, mes) {
  const p = estat().docs.get(doc)?.find((x) => x.title === mes);
  if (!p) return [];
  const capRow = p.files.findIndex((r) => (r ?? []).some((v) => v !== "" && v !== null));
  return p.files.slice(capRow + 1).filter((r) => r && String(r[COL("Nº Comanda")] ?? "") !== "");
}
const estatDe = (r) => String(r[COL("Estat de l'entrega")] ?? "").toLowerCase();
/** El que la fulla diu que hi ha a la bossa: sense dia i sense tancar. */
function bossaFulla(doc, mes) {
  return filesDe(doc, mes).filter((r) => (r[COL("Data entrega")] === "" || r[COL("Data entrega")] == null) && !/entregat|incid/.test(estatDe(r))).length;
}
function entregatsFulla(mes) {
  return Object.values(DOCS).reduce((n, doc) => n + filesDe(doc, mes).filter((r) => estatDe(r) === "entregat").length, 0);
}
/** El número que la app posa al costat de "Bossa · X" al Calendari. */
async function bossaApp(nom) {
  const cap = page.locator("div.hairline", { has: page.getByText(`Bossa · ${nom}`, { exact: true }) }).first();
  return Number((await cap.locator("span.tabular-nums").last().innerText({ timeout: 5000 }).catch(() => "NaN")).trim());
}
async function comparar(mes) {
  await page.getByRole("button", { name: /Calendari/ }).first().click(); await page.waitForTimeout(1500);
  for (const [nom, doc] of Object.entries(DOCS)) {
    const app = await bossaApp(nom), fulla = bossaFulla(doc, mes);
    nota(app === fulla ? "OK" : "BUG", `${mes} · bossa ${nom}: app ${app}, fulla ${fulla}`);
  }
  await page.getByRole("button", { name: /Historial/ }).first().click(); await page.waitForTimeout(1500);
  const txt = await page.locator("body").innerText();
  const app = Number(txt.match(/Entregats\s*\n\s*(\d+)/)?.[1] ?? NaN), fulla = entregatsFulla(mes);
  nota(app === fulla ? "OK" : "DIFERÈNCIA", `${mes} · entregats a l'historial: app ${app}, fulla ${fulla}`);
}

await pas(page, "comparar app i fulla a DIC 26 i NOV 26", async () => {
  await comparar(MES_ACTUAL);
  await inici(page);
  await triarMes(MES_ABANS);
  await comparar(MES_ABANS);
  await inici(page);
  await triarMes(MES_ACTUAL);
});

await pas(page, "mentre arriba NOV (lent), no s'ensenyen les comandes de DIC", async () => {
  await inici(page);
  await triarMes(MES_ABANS, false);
  await page.waitForTimeout(700);
  const carregant = await page.getByText(`Carregant ${MES_ABANS}…`).isVisible().catch(() => false);
  const veigDic = await page.getByText("MARIA SOLER", { exact: true }).first().isVisible().catch(() => false);
  if (veigDic) nota("BUG", "amb NOV 26 triat i encara carregant, s'ensenyen comandes de DIC 26 que es podrien tocar");
  else if (carregant) nota("OK", "surt 'Carregant NOV 26…' i res de DIC 26");
  else nota("INFO", "ni carregant ni DIC: potser ja havia arribat");
  await carregat();
  if (!(await page.getByText("NOVEMBRE DOS", { exact: true }).first().isVisible().catch(() => false))) {
    await page.getByRole("button", { name: /Calendari/ }).first().click(); await page.waitForTimeout(1200);
  }
  if (!(await page.getByText("NOVEMBRE DOS", { exact: true }).first().isVisible().catch(() => false))) nota("BUG", "un cop carregat NOV 26 no surt NOVEMBRE DOS");
  else nota("OK", "un cop carregat, ensenya NOV 26");
  await inici(page);
  await triarMes(MES_ACTUAL);
});

await pas(page, "anar i tornar ràpid amb NOV lent: no pot quedar DIC amb dades de NOV", async () => {
  await inici(page);
  await triarMes(MES_ABANS, false);
  await page.waitForTimeout(300);
  await triarMes(MES_ACTUAL, false);
  await page.waitForTimeout(6000);
  const cap = await mesCapcalera();
  await page.getByRole("button", { name: /Calendari/ }).first().click(); await page.waitForTimeout(1500);
  const veigNov = await page.getByText("NOVEMBRE DOS", { exact: true }).first().isVisible().catch(() => false);
  const veigDic = await page.getByText("ANNA PUIG", { exact: true }).first().isVisible().catch(() => false);
  if (cap === MES_ACTUAL && veigNov && !veigDic) nota("BUG", "diu DIC 26 però ensenya les comandes de NOV 26 (la resposta lenta de novembre ha trepitjat la de desembre)");
  else if (cap === MES_ACTUAL && veigDic && !veigNov) nota("OK", "diu DIC 26 i ensenya DIC 26");
  else nota("INFO", `capçalera ${cap}, veig NOVEMBRE DOS=${veigNov}, ANNA PUIG=${veigDic}`);
});

await pas(page, "10 anades i tornades seguides", async () => {
  await inici(page);
  for (let i = 0; i < 10; i++) await triarMes(i % 2 === 0 ? MES_ABANS : MES_ACTUAL, false);
  await page.waitForTimeout(8000);
  const cap = await mesCapcalera();
  await page.getByRole("button", { name: /Calendari/ }).first().click(); await page.waitForTimeout(1500);
  const veigNov = await page.getByText("NOVEMBRE DOS", { exact: true }).first().isVisible().catch(() => false);
  if (cap !== MES_ACTUAL) nota("BUG", `després de 10 canvis acabant a DIC 26, la capçalera diu ${cap}`);
  else if (veigNov) nota("BUG", "després de 10 canvis acabant a DIC 26, s'hi veuen comandes de NOV 26");
  else nota("OK", "acaba a DIC 26 amb les dades de DIC 26");
});

await pas(page, "entregar sense cobertura a NOV 26 i canviar a DIC 26 abans que pugi", async () => {
  await inici(page);
  await triarMes(MES_ABANS);
  // NOVEMBRE DOS és a la bossa: primer s'assigna a avui, i llavors surt a Avui.
  await page.getByRole("button", { name: /Calendari/ }).first().click(); await page.waitForTimeout(1500);
  // El dia d'avui a Madrid (el del mòbil), no el del servidor de proves.
  const avui = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date()).split("-").reverse().join("/");
  await page.getByRole("button", { name: new RegExp(`^${avui}`) }).first().click();
  await page.waitForTimeout(800);
  await page.getByText("NOVEMBRE DOS", { exact: true }).first().click();
  await finsQue(() => typeof filesDe("doc-oficina", MES_ABANS).find((r) => r[COL("Nº Comanda")] === "C26100002")?.[COL("Data entrega")] === "number");
  await inici(page);
  await ctx.setOffline(true);
  const t = targeta(page, "NOVEMBRE DOS");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await t.getByPlaceholder("0,00").fill("25");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await page.waitForTimeout(800);
  await triarMes(MES_ACTUAL, false);
  await ctx.setOffline(false);
  await page.getByRole("button", { name: /Actualizar/ }).first().click().catch(() => {});
  await finsQue(() => estatDe(filesDe("doc-oficina", MES_ABANS).find((r) => r[COL("Nº Comanda")] === "C26100002") ?? []) === "entregat");
  const nov = filesDe("doc-oficina", MES_ABANS).find((r) => r[COL("Nº Comanda")] === "C26100002");
  const dic = filesDe("doc-oficina", MES_ACTUAL).find((r) => r[COL("Nº Comanda")] === "C26100002");
  if (estatDe(nov ?? []) === "entregat") nota("OK", "s'ha escrit a NOV 26, on era");
  else nota("BUG", `l'entrega feta a NOV 26 no hi és (Estat=${JSON.stringify(nov?.[COL("Estat de l'entrega")])})`);
  if (dic) nota("BUG", "ha aparegut a DIC 26");
});

await pas(page, "crear una comanda amb NOV 26 triat: va a NOV 26", async () => {
  await inici(page);
  await triarMes(MES_ABANS);
  await page.goto(BASE + "/nova-comanda", { waitUntil: "networkidle" });
  await page.locator("#comanda").fill("C26100099");
  await page.locator("#customer").fill("CREADA A NOVEMBRE");
  await page.getByRole("button", { name: "Crear comanda" }).click();
  await finsQue(() => filesDe("doc-oficina", MES_ABANS).some((r) => r[COL("Nº Comanda")] === "C26100099"));
  const nov = filesDe("doc-oficina", MES_ABANS).some((r) => r[COL("Nº Comanda")] === "C26100099");
  const dic = filesDe("doc-oficina", MES_ACTUAL).some((r) => r[COL("Nº Comanda")] === "C26100099");
  nota(nov && !dic ? "OK" : "BUG", `la comanda nova: a NOV 26=${nov}, a DIC 26=${dic}`);
});

await pas(page, "en recarregar, segueix al mes triat (i quant triga, ja compilat)", async () => {
  await inici(page);
  await triarMes(MES_ABANS);
  const t0 = Date.now();
  await page.reload({ waitUntil: "networkidle" });
  // Carregat quan diu "Actualizado" (a NOV 26 no hi ha res per avui: no surt "Ruta d'avui").
  await page.getByText(/Actualizado/).first().waitFor({ timeout: 40000 }).catch(() => {});
  nota("INFO", `recarregar fins veure Avui: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await tancarAvisos(page);
  nota("INFO", `després de recarregar, la capçalera diu ${await mesCapcalera()}`);
  await triarMes(MES_ACTUAL);
  await comparar(MES_ACTUAL);
});

for (const a of estat().avisos) nota("BUG", `La fulla marcaria ${a.pestanya}!${a.cela} = ${JSON.stringify(a.valor)}: ${a.motiu}`);
resum();
await browser.close();
