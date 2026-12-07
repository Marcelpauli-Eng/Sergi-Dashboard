import { obrir, pas, login, targeta, esperaSync, filaDe, nota, COL, estat, resum, inici } from "./comu.mjs";
const OF = "doc-oficina", T = "DIC 26";
const { browser, ctx, page } = await obrir();
const imports = () => estat().docs.get("doc-privat").find((p) => p.title === "Imports").files;

await pas(page, "comanda sense tancar: 'Sí, es va entregar' (ROSA, del dia 4)", async () => {
  await login(page);
  await page.getByRole("button", { name: "Sí, es va entregar" }).click({ timeout: 8000 });
  await page.getByRole("button", { name: "Confirmar" }).click({ timeout: 5000 });
  await esperaSync(page, 4000);
  const f = filaDe(OF, T, "C26110007");
  nota("INFO", `ROSA a la fulla: Estat=${JSON.stringify(f?.[COL("Estat de l'entrega")])}, Data entrega=${JSON.stringify(f?.[COL("Data entrega")])}`);
  if (f?.[COL("Estat de l'entrega")] !== "Entregat") nota("BUG", "ROSA no ha quedat com a Entregat");
  const dia = Math.floor(Number(f?.[COL("Data entrega")]));
  const quatreDies = Math.floor((Date.UTC(2026, 11, 4) - Date.UTC(1899, 11, 30)) / 86400000);
  const avui = Math.floor((Date.now() - Date.UTC(1899, 11, 30)) / 86400000);
  if (dia === avui) nota("BUG", "ROSA s'havia de repartir el dia 4 però queda com a entregada AVUI: a l'historial i a la factura surt amb el dia d'avui");
  else if (dia === quatreDies) nota("OK", "queda entregada el dia que tocava (el 4)");
});

await pas(page, "historial: treure com entregada PERE VIDAL (ahir)", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Historial/ }).first().click();
  await page.waitForTimeout(1500);
  await page.locator('text="PERE VIDAL" >> visible=true').first().click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /Treure com entregada/ }).first().click({ timeout: 8000 });
  await esperaSync(page, 4000);
  const f = filaDe(OF, T, "C26110004");
  if (f?.[COL("Estat de l'entrega")]) nota("BUG", `PERE segueix amb Estat=${f[COL("Estat de l'entrega")]}`);
  if (f?.[COL("Data entrega")] === "") nota("BUG", "en treure com entregada PERE, perd el dia (ni a l'historial ni al calendari: torna a la bossa)");
  const imp = imports().find((r) => r[0] === "C26110004");
  nota("INFO", `import de PERE després de treure-la: ${JSON.stringify(imp?.[1])}`);
});

await pas(page, "sense cobertura: entregar JULIA i que pugi en tornar la xarxa", async () => {
  await inici(page);
  await ctx.setOffline(true);
  const t = targeta(page, "JULIA CASAS");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await t.getByPlaceholder("0,00").fill("30");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await page.waitForTimeout(1500);
  const txt = await page.locator("body").innerText();
  if (!/pendent|sense connexió|sin conexión|offline|cua/i.test(txt)) nota("INFO", "sense xarxa no veig cap avís de pendent de pujar");
  if (filaDe(OF, T, "C26110002")?.[COL("Estat de l'entrega")]) nota("BUG", "sense xarxa ja és a la fulla?");
  await ctx.setOffline(false);
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: /Actualizar/ }).first().click().catch(() => {});
  await esperaSync(page, 5000);
  const f = filaDe(OF, T, "C26110002");
  if (f?.[COL("Estat de l'entrega")] !== "Entregat") nota("BUG", `en tornar la xarxa, JULIA no s'ha pujat: ${JSON.stringify(f?.[COL("Estat de l'entrega")])}`);
  else nota("OK", "pujada en tornar la xarxa");
  if (imports().find((r) => r[0] === "C26110002")?.[1] !== 30) nota("BUG", "l'import de JULIA no s'ha pujat");
});

await pas(page, "doble toc a 'Entregat' (ALEJANDRO)", async () => {
  await inici(page);
  const t = targeta(page, "ALEJANDRO RUIZ");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await t.getByPlaceholder("0,00").fill("20");
  const b = t.getByRole("button", { name: "Entregat" }).first();
  await Promise.all([
    b.click({ timeout: 3000 }).catch(() => {}),
    b.click({ force: true, timeout: 3000 }).catch(() => {}),
  ]);
  await esperaSync(page, 4000);
  const n = imports().filter((r) => r[0] === "C26110003").length;
  if (n > 1) nota("BUG", `doble toc: ${n} files d'import per a ALEJANDRO`);
  const files = estat().docs.get(OF).find((p) => p.title === T).files.filter((r) => r[COL("Nº Comanda")] === "C26110003");
  if (files.length !== 1) nota("BUG", `doble toc: ALEJANDRO surt ${files.length} vegades a la fulla`);
  else nota("OK", "un sol registre");
});

await pas(page, "enllaços: Trucar i Navegar de MARIA", async () => {
  await inici(page);
  const t = targeta(page, "MARIA SOLER");
  const tel = await t.getByRole("link", { name: /Trucar/ }).first().getAttribute("href").catch(() => null);
  if (tel !== "tel:658059343") nota("BUG", `Trucar a MARIA → ${tel}`); else nota("OK", "Trucar → tel:658059343");
  await t.getByRole("button", { name: "Navegar" }).first().click();
  await page.waitForTimeout(800);
});

await pas(page, "Validar (avisar el client)", async () => {
  await inici(page);
  const t = targeta(page, "MARIA SOLER");
  await t.getByRole("button", { name: /Validar/ }).first().click();
  await page.waitForTimeout(1000);
});

await pas(page, "factures: generar factura", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Factures/ }).first().click();
  await page.waitForTimeout(2500);
  const g = page.getByRole("button", { name: "Generar factura" });
  if (await g.isVisible().catch(() => false)) { await g.click(); await page.waitForTimeout(2000); }
  const txt = await page.locator("body").innerText();
  const e = txt.match(/.{0,60}(error|No s'ha pogut|no s'ha pogut).{0,80}/i);
  if (e) nota("BUG", `a factures surt: ${e[0]}`);
});

await pas(page, "informes", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Informes/ }).first().click();
  await page.waitForTimeout(3000);
  const txt = await page.locator("body").innerText();
  const e = txt.match(/.{0,60}(error|No s'ha pogut|no s'ha pogut).{0,80}/i);
  if (e) nota("BUG", `a informes surt: ${e[0]}`);
});

await pas(page, "ajustos: obrir i desar", async () => {
  await inici(page);
  await page.getByRole("button", { name: "Ajustos" }).first().click();
  await page.waitForTimeout(1500);
  const b = page.getByRole("button", { name: /Dades de facturació|Facturació|Emissor/ }).first();
  if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(1000); }
  const desar = page.getByRole("button", { name: "Desar" }).first();
  if (await desar.isVisible().catch(() => false)) { await desar.click(); await page.waitForTimeout(2500); }
  const txt = await page.locator("body").innerText();
  const e = txt.match(/.{0,60}(error|No s'ha pogut|no s'ha pogut).{0,80}/i);
  if (e) nota("BUG", `a ajustos surt: ${e[0]}`);
});

for (const a of estat().avisos) nota("BUG", `La fulla marcaria ${a.pestanya}!${a.cela} = ${JSON.stringify(a.valor)}: ${a.motiu}`);
resum();
await browser.close();
