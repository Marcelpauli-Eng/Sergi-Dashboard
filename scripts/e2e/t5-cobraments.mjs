/**
 * El ciclo de una factura: emitirla, marcarla enviada y cobrada (pantalla
 * Cobraments, botón "Cobrar" de Avui), cambiarle la fecha y borrarla.
 */
import { obrir, pas, login, targeta, esperaSync, fulla, nota, estat, resum, tancarAvisos, inici } from "./comu.mjs";
const { browser, ctx, page } = await obrir();
await login(page); await tancarAvisos(page);

/** La última factura de la pestaña Factures del privado. */
function factura() {
  const f = fulla("doc-privat", "Factures");
  const files = (f?.files ?? []).filter((r) => r.some((v) => v !== "" && v !== null));
  return files.length > 1 ? files.at(-1) : null;
}
const COL_DATA = 1, COL_ESTAT = 10;
/** La fila de una factura en Cobraments, por su número. */
const filaCobrament = (num) => page.locator("li", { hasText: num }).first();

async function obrirCobraments() {
  await inici(page);
  await page.getByRole("button", { name: "Cobrar" }).first().click();
  await page.waitForTimeout(2500);
}

await pas(page, "preparar: entregar MARIA (45) i emetre la factura", async () => {
  const t = targeta(page, "MARIA SOLER");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await t.getByPlaceholder("0,00").fill("45");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await esperaSync(page, 3000);
  await inici(page);
  await page.getByRole("button", { name: /Factures/ }).first().click(); await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "Generar factura" }).click(); await page.waitForTimeout(2000);
  await page.getByRole("button", { name: /Emetre factura/ }).click(); await page.waitForTimeout(4000);
  const f = factura();
  if (!f) { nota("BUG", "no s'ha emès la factura"); return; }
  nota("OK", `factura ${f[0]} emesa, estat a la fulla: ${JSON.stringify(f[COL_ESTAT])}`);
  // La data, la d'avui a Madrid (el mòbil), no la d'UTC: a les 00:30 ja és demà.
  const avui = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
  if (!String(f[COL_DATA]).includes(avui)) nota("BUG", `la factura porta data ${JSON.stringify(f[COL_DATA])} i avui a Madrid és ${avui}`);
  else nota("OK", `data de la factura = avui a Madrid (${avui})`);
});

const NUM = () => String(factura()?.[0] ?? "").padStart(6, "0");

await pas(page, "Cobraments: la factura hi surt com a Emesa", async () => {
  await obrirCobraments();
  const li = filaCobrament(NUM());
  if (!(await li.isVisible().catch(() => false))) { nota("BUG", `la factura ${NUM()} no surt a Cobraments`); return; }
  const emesa = li.getByRole("button", { name: "Emesa", exact: true });
  if ((await emesa.getAttribute("aria-pressed")) !== "true") nota("BUG", "no hi surt marcada com a Emesa");
  else nota("OK", "surt com a Emesa");
});

await pas(page, "marcar-la Enviada i després Cobrada", async () => {
  const li = filaCobrament(NUM());
  await li.getByRole("button", { name: "Enviada", exact: true }).click();
  await page.waitForTimeout(2500);
  if (factura()?.[COL_ESTAT] !== "Enviada") nota("BUG", `després d'Enviada, la fulla diu ${JSON.stringify(factura()?.[COL_ESTAT])}`);
  else nota("OK", "Enviada a la fulla");
  await li.getByRole("button", { name: "Cobrada", exact: true }).click();
  await page.waitForTimeout(2500);
  if (factura()?.[COL_ESTAT] !== "Cobrada") nota("BUG", `després de Cobrada, la fulla diu ${JSON.stringify(factura()?.[COL_ESTAT])}`);
  else nota("OK", "Cobrada a la fulla");
  const txt = await page.locator("body").innerText();
  if (/No s'ha pogut|error/i.test(txt)) nota("BUG", `surt: ${txt.match(/.{0,60}(No s'ha pogut|error).{0,80}/i)?.[0]}`);
});

await pas(page, "recarregar: segueix Cobrada, i el filtre 'Cobrada' la mostra", async () => {
  await obrirCobraments();
  const li = filaCobrament(NUM());
  if ((await li.getByRole("button", { name: "Cobrada", exact: true }).getAttribute("aria-pressed")) !== "true") nota("BUG", "en recarregar ja no surt com a Cobrada");
  else nota("OK", "segueix Cobrada en recarregar");
  // El filtre: el primer grup de botons, abans de la llista.
  await page.getByRole("button", { name: "Cobrada", exact: true }).first().click();
  await page.waitForTimeout(800);
  if (!(await filaCobrament(NUM()).isVisible().catch(() => false))) nota("BUG", "el filtre 'Cobrada' no la mostra");
  await page.getByRole("button", { name: "Emesa", exact: true }).first().click();
  await page.waitForTimeout(800);
  if (await filaCobrament(NUM()).isVisible().catch(() => false)) nota("BUG", "el filtre 'Emesa' mostra una de cobrada");
  else nota("OK", "els filtres separen bé");
  await page.getByRole("button", { name: "Totes", exact: true }).first().click();
});

await pas(page, "sense cobertura no es pot canviar l'estat", async () => {
  await obrirCobraments();
  await ctx.setOffline(true);
  await page.waitForTimeout(800);
  const b = filaCobrament(NUM()).getByRole("button", { name: "Emesa", exact: true });
  if (!(await b.isDisabled().catch(() => false))) nota("BUG", "sense cobertura el botó d'estat segueix actiu");
  else nota("OK", "sense cobertura, botons desactivats");
  await ctx.setOffline(false);
  await page.waitForTimeout(800);
});

await pas(page, "Factures: canviar la data de la factura", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Factures/ }).first().click(); await page.waitForTimeout(2500);
  const camp = page.getByLabel(`Data de la factura ${NUM()}`);
  await camp.fill("2026-12-31");
  await camp.blur();
  await page.waitForTimeout(3000);
  const f = factura();
  if (!String(f?.[COL_DATA]).includes("2026-12-31")) nota("BUG", `la data a la fulla és ${JSON.stringify(f?.[COL_DATA])}`);
  else nota("OK", "data canviada a la fulla");
});

await pas(page, "Factures: esborrar-la i que les comandes es puguin tornar a facturar", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Factures/ }).first().click(); await page.waitForTimeout(2500);
  const num = NUM();
  await page.getByRole("button", { name: `Esborrar la factura ${num}` }).click();
  await page.getByRole("button", { name: /Sí, esborrar/ }).click();
  await page.waitForTimeout(4000);
  if (factura()) nota("BUG", `la factura segueix a la fulla: ${JSON.stringify(factura()?.slice(0, 4))}`);
  else nota("OK", "esborrada de la fulla");
  await inici(page);
  await page.getByRole("button", { name: /Factures/ }).first().click(); await page.waitForTimeout(2500);
  const g = page.getByRole("button", { name: "Generar factura" });
  if (await g.isDisabled().catch(() => true)) nota("BUG", "esborrada la factura, les comandes no es poden tornar a facturar");
  else nota("OK", "les comandes tornen a estar per facturar");
});

for (const a of estat().avisos) nota("BUG", `La fulla marcaria ${a.pestanya}!${a.cela} = ${JSON.stringify(a.valor)}: ${a.motiu}`);
resum();
await browser.close();
