import { obrir, pas, login, targeta, esperaSync, fulla, nota, COL, estat, resum, tancarAvisos, inici, BASE, S } from "./comu.mjs";
const OF = "doc-oficina", T = "DIC 26";
const { browser, ctx, page } = await obrir();
await login(page); await tancarAvisos(page);

await pas(page, "preparar: entregar MARIA (45) i JULIA (30)", async () => {
  for (const [c, imp] of [["MARIA SOLER", "45"], ["JULIA CASAS", "30"]]) {
    const t = targeta(page, c);
    await t.getByRole("button", { name: "Entregat" }).first().click();
    await t.getByPlaceholder("0,00").fill(imp);
    await t.getByRole("button", { name: "Entregat" }).first().click();
    await page.waitForTimeout(1200);
  }
  await esperaSync(page, 3500);
});

await pas(page, "emetre factura a WINKAPLAST (el client per defecte)", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Factures/ }).first().click(); await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "Generar factura" }).click(); await page.waitForTimeout(2000);
  const sel = page.locator("select").first();
  const opcions = await sel.locator("option").allTextContents();
  nota("INFO", `clients: ${opcions.join(" | ")}`);
  const emet = page.getByRole("button", { name: /Emetre factura/ });
  const etiqueta = await emet.textContent();
  nota("INFO", `botó: ${etiqueta}`);
  await emet.click(); await page.waitForTimeout(4000);
  const f = fulla("doc-privat", "Factures");
  if (!f) { nota("BUG", "no s'ha creat la pestanya Factures al privat"); return; }
  const files = f.files.filter((r) => r.some((v) => v !== ""));
  nota("INFO", `Factures: ${files.length - 1} factura(es); última: ${JSON.stringify(files.at(-1)?.slice(0, 10))}`);
  const txt = await page.locator("body").innerText();
  if (/No s'ha pogut|error/i.test(txt)) nota("BUG", `en emetre: ${txt.match(/.{0,60}(No s'ha pogut|error).{0,80}/i)?.[0]}`);
  if (!(await page.getByRole("button", { name: /PDF/ }).first().isVisible().catch(() => false))) nota("BUG", "després d'emetre no surt el botó PDF");
  else {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }).catch(() => null), page.getByRole("button", { name: /PDF/ }).first().click()]);
    if (!d) nota("BUG", "el PDF no es descarrega"); else nota("OK", `PDF descarregat: ${d.suggestedFilename()}`);
  }
});

await pas(page, "no es pot facturar dues vegades la mateixa comanda", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Factures/ }).first().click(); await page.waitForTimeout(2500);
  const generar = page.getByRole("button", { name: "Generar factura" });
  // Si ja no queda res per facturar, el botó surt desactivat: és el que volem.
  if (await generar.isDisabled()) { nota("OK", "les ja facturades no es tornen a oferir (res per facturar, botó desactivat)"); return; }
  await generar.click(); await page.waitForTimeout(2000);
  const txt = await page.locator("body").innerText();
  if (/C26110001|C26110002/.test(txt) && /Emetre factura · [1-9]/.test(txt)) nota("BUG", "les comandes ja facturades es tornen a oferir per facturar");
  else nota("OK", "les ja facturades no es tornen a oferir");
  await page.getByRole("button", { name: "Tancar" }).first().click().catch(() => {});
});

await pas(page, "marcar la factura com a cobrada", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Factures/ }).first().click(); await page.waitForTimeout(2500);
  const b = page.getByRole("button", { name: /Cobrada/ }).first();
  if (!(await b.isVisible().catch(() => false))) { nota("INFO", "no trobo el botó 'Cobrada'"); return; }
  await b.click(); await page.waitForTimeout(3000);
  const f = fulla("doc-privat", "Factures").files.filter((r) => r.some((v) => v !== "")).at(-1);
  nota("INFO", `estat a la fulla: ${JSON.stringify(f?.[10])}`);
});

await pas(page, "comanda nova amb un número que ja hi és", async () => {
  await page.goto(BASE + "/nova-comanda", { waitUntil: "networkidle" });
  await page.locator("#comanda").fill("C26110006");
  await page.locator("#customer").fill("REPETIDA");
  await page.getByRole("button", { name: "Crear comanda" }).click(); await page.waitForTimeout(3000);
  const txt = await page.locator("body").innerText();
  if (!/Ja hi ha una comanda|altra part/i.test(txt)) nota("BUG", "amb un número repetit no avisa");
  else nota("OK", "avisa que el número ja hi és");
  const n0 = fulla(OF, T).files.filter((r) => r[COL("Nº Comanda")] === "C26110006").length;
  const part = page.getByRole("button", { name: /Afegir com a altra part/ });
  if (await part.isVisible().catch(() => false)) {
    await part.click(); await page.waitForTimeout(3500);
    const n1 = fulla(OF, T).files.filter((r) => r[COL("Nº Comanda")] === "C26110006").length;
    if (n1 !== n0 + 1) nota("BUG", `'altra part' no afegeix la fila (${n0} → ${n1})`); else nota("OK", "afegida com a segona part");
  }
});

await pas(page, "pantalla d'ordinador: totes les pestanyes", async () => {
  const p2 = await ctx.browser().newPage({ viewport: { width: 1440, height: 900 } });
  p2.on("pageerror", (e) => nota("BUG", `Error de pantalla (ordinador): ${e.message.slice(0, 200)}`));
  p2.on("console", (m) => { if (m.type() === "error") nota("CONSOLA", `(ordinador) ${m.text().slice(0, 200)}`); });
  await p2.context().addCookies(await ctx.cookies());
  await p2.goto(BASE + "/", { waitUntil: "networkidle" }); await p2.waitForTimeout(2500);
  await tancarAvisos(p2);
  for (const tab of ["Calendari", "Historial", "Factures", "Informes", "Avui"]) {
    await p2.getByRole("button", { name: new RegExp(tab) }).first().click().catch(() => nota("FALLA", `ordinador: no trobo ${tab}`));
    await p2.waitForTimeout(1800);
    await p2.screenshot({ path: `${S}/captures/escriptori-${tab}.png` });
  }
  const sel = p2.locator("aside select, select").first();
  const opts = await sel.locator("option").allTextContents().catch(() => []);
  nota("INFO", `selector de fulls a l'ordinador: ${opts.join(", ")}`);
  await p2.close();
});

for (const a of estat().avisos) nota("BUG", `La fulla marcaria ${a.pestanya}!${a.cela} = ${JSON.stringify(a.valor)}: ${a.motiu}`);
resum();
await browser.close();
