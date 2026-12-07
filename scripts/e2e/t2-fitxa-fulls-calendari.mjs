import { obrir, pas, login, esperaSync, filaDe, fulla, nota, COL, estat, resum, tancarAvisos, BASE, inici, S } from "./comu.mjs";
const OF = "doc-oficina", T = "DIC 26";
const { browser, page } = await obrir();
await login(page); await tancarAvisos(page);

async function obrirFitxa(text, client) {
  await page.getByRole("button", { name: "Cercar comandes" }).first().click();
  await page.getByPlaceholder(/Cerca per comanda/).fill(text);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: new RegExp(client) }).last().click();
  await page.waitForTimeout(700);
}

await pas(page, "cercar ANNA i obrir la fitxa", async () => {
  await obrirFitxa("ANNA", "ANNA PUIG");
  if (!(await page.getByRole("button", { name: "Editar les dades" }).first().isVisible().catch(() => false))) nota("BUG", "la fitxa d'ANNA no té el botó d'editar");
});

await pas(page, "editar ANNA: telèfon i número de comanda", async () => {
  await page.getByRole("button", { name: "Editar les dades" }).first().click();
  await page.getByLabel("Telèfon").fill("611 22 23 33");
  await page.getByLabel("Nº Comanda").fill("C26110099");
  await page.getByRole("button", { name: "Desar" }).click();
  await esperaSync(page, 3500);
  const f = filaDe(OF, T, "C26110099");
  if (!f) nota("BUG", "el número nou C26110099 no és a la fulla");
  else {
    nota("OK", "número canviat a la fulla");
    if (f[COL("Telèfon")] !== "611 22 23 33") nota("BUG", `telèfon = ${JSON.stringify(f[COL("Telèfon")])}`);
  }
  if (filaDe(OF, T, "C26110005")) nota("BUG", "el número vell C26110005 segueix a la fulla");
  const txt = await page.locator("body").innerText();
  if (/error|No s'ha pogut/i.test(txt)) nota("BUG", `després de desar surt: ${txt.match(/.{0,60}(error|No s'ha pogut).{0,80}/i)?.[0]}`);
});

await pas(page, "esborrar la comanda C26110099 i desfer", async () => {
  await inici(page);
  await obrirFitxa("C26110099", "ANNA PUIG");
  await page.getByRole("button", { name: "Editar les dades" }).first().click();
  await page.getByRole("button", { name: /Esborrar la comanda/ }).click();
  await page.getByRole("button", { name: /Sí, esborra-la/ }).click();
  await esperaSync(page, 3000);
  if (filaDe(OF, T, "C26110099")) nota("BUG", "esborrada però segueix a la fulla");
  else nota("OK", "esborrada de la fulla");
  await page.getByRole("button", { name: /Desfer/ }).first().click({ timeout: 8000 });
  await esperaSync(page, 3500);
  const f = filaDe(OF, T, "C26110099");
  if (!f) nota("BUG", "Desfer no torna la comanda esborrada a la fulla");
  else {
    nota("OK", "desfet: la comanda torna a la fulla");
    if (f[COL("Client")] !== "ANNA PUIG" || f[COL("Telèfon")] !== "611 22 23 33") nota("BUG", `la comanda restaurada no és igual: ${JSON.stringify(f.slice(0, 8))}`);
    if (typeof f[COL("Data")] !== "number") nota("BUG", `la data de la comanda restaurada ja no és una data: ${JSON.stringify(f[COL("Data")])}`);
  }
});

await pas(page, "menú de fulls: canviar a NOV 26 i tornar", async () => {
  await inici(page);
  await page.getByRole("button", { name: "Menú" }).click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "NOV 26", exact: true }).click();
  await esperaSync(page, 3000);
  await page.screenshot({ path: `${S}/captures/04b-nov26.png` });
  const visible = await page.locator("body").innerText();
  if (!visible.includes("NOV 26")) nota("BUG", "després de triar NOV 26, la pantalla no diu NOV 26 enlloc");
  else nota("OK", "llegint NOV 26");
  const txt = await page.locator("body").innerText();
  if (/error/i.test(txt)) nota("BUG", "error en canviar a NOV 26");
  await page.getByRole("button", { name: "Menú" }).click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "DIC 26", exact: true }).click();
  await esperaSync(page, 3000);
});

await pas(page, "menú de fulls: crear GEN 27", async () => {
  await inici(page);
  await page.getByRole("button", { name: "Menú" }).click();
  await page.waitForTimeout(1000);
  const boto = page.getByRole("button", { name: "Crear el full GEN 27" });
  if (!(await boto.isVisible().catch(() => false))) { nota("BUG", "no surt el botó + GEN 27"); return; }
  await boto.click();
  await page.getByRole("button", { name: "Crear GEN 27" }).click();
  await esperaSync(page, 3000);
  const g = fulla(OF, "GEN 27");
  if (!g) { nota("BUG", "GEN 27 no s'ha creat"); return; }
  nota("OK", `GEN 27 creat, taula: ${JSON.stringify(g.taules.map((t) => [t.nom, t.fila, t.fi]))}`);
  if (g.files.slice(1).flat().some((v) => v !== "" && v !== null)) nota("BUG", "GEN 27 té dades copiades de DIC 26");
  if (!(await page.getByText(/Creat GEN 27/).isVisible().catch(() => false))) nota("BUG", "no surt el missatge de creat");
  if (!(await page.getByRole("button", { name: "GEN 27", exact: true }).isVisible().catch(() => false))) nota("BUG", "GEN 27 no surt a la llista de fulls");
  await page.getByRole("button", { name: "Menú" }).click();
});

await pas(page, "calendari: obrir demà i assignar-hi JORDI BRICO de la bossa", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Calendari/ }).first().click();
  await page.waitForTimeout(1500);
  await tancarAvisos(page);
  const dema = new Date(Date.now() + 86400000);
  const etiqueta = `${String(dema.getDate()).padStart(2, "0")}/${String(dema.getMonth() + 1).padStart(2, "0")}/${dema.getFullYear()}`;
  await page.getByRole("button", { name: new RegExp(`^${etiqueta}`) }).first().click();
  await page.waitForTimeout(1000);
  await page.getByText("JORDI BRICO", { exact: true }).first().click();
  await esperaSync(page, 3500);
  const f = filaDe("doc-brico", T, "1308008929");
  if (typeof f?.[COL("Data entrega")] !== "number") nota("BUG", `JORDI BRICO no ha quedat assignat a demà: ${JSON.stringify(f?.[COL("Data entrega")])}`);
  else nota("OK", "JORDI BRICO assignat (Data entrega és una data)");
});

await pas(page, "calendari: treure JORDI BRICO del dia", async () => {
  const x = page.getByText("JORDI BRICO", { exact: true }).first()
    .locator("xpath=ancestor::*[.//button[normalize-space()='Treure']][1]")
    .getByRole("button", { name: "Treure", exact: true });
  await x.click({ timeout: 8000 });
  await esperaSync(page, 3500);
  const f = filaDe("doc-brico", T, "1308008929");
  if (f?.[COL("Data entrega")] !== "" && f?.[COL("Data entrega")] !== undefined) nota("BUG", `treure del dia no buida la data: ${JSON.stringify(f?.[COL("Data entrega")])}`);
  else nota("OK", "tret del dia");
});

await pas(page, "nova comanda a la bossa de Bricomuebles", async () => {
  await inici(page);
  await page.getByRole("button", { name: /Calendari/ }).first().click(); await page.waitForTimeout(1500);
  await page.getByRole("link", { name: "Crear una comanda a Bricomuebles" }).click().catch(async () => {
    await page.getByRole("button", { name: "Crear una comanda a Bricomuebles" }).click();
  });
  await page.waitForURL(/nova-comanda/, { timeout: 15000 });
  await page.locator("#comanda").fill("1308009999");
  await page.locator("#customer").fill("NOVA BRICO");
  await page.locator("#address").fill("Carrer Nou 12");
  await page.locator("#city").fill("08770 Sant Sadurní");
  await page.getByRole("button", { name: "Crear comanda" }).click();
  await page.waitForTimeout(4000);
  const f = filaDe("doc-brico", T, "1308009999");
  if (!f) nota("BUG", "la comanda nova no és a la fulla de Bricomuebles");
  else {
    nota("OK", "comanda nova a la fulla de Bricomuebles");
    if (typeof f[COL("Data")] !== "number") nota("BUG", `la Data de la nova no és una data: ${JSON.stringify(f[COL("Data")])}`);
  }
  if (filaDe(OF, T, "1308009999")) nota("BUG", "la comanda de Bricomuebles ha anat a la fulla de l'oficina");
  await page.goto(BASE + "/", { waitUntil: "networkidle" }); await esperaSync(page); await tancarAvisos(page);
});

await pas(page, "moure NOVEMBRE DOS (bossa de NOV 26) a DIC 26", async () => {
  await inici(page);
  await page.getByRole("button", { name: "Menú" }).click(); await page.waitForTimeout(800);
  await page.getByRole("button", { name: "NOV 26", exact: true }).click(); await esperaSync(page, 3000);
  await page.getByRole("button", { name: /Calendari/ }).first().click(); await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Passar comandes a un altre full" }).first().click();
  await page.waitForTimeout(700);
  await page.getByText("NOVEMBRE DOS", { exact: true }).first().click();
  await page.getByLabel("Full de destí").selectOption("DIC 26");
  await page.getByRole("button", { name: /^Moure/ }).click();
  await esperaSync(page, 4000);
  if (filaDe(OF, "NOV 26", "C26100002")) nota("BUG", "NOVEMBRE DOS segueix a NOV 26");
  const f = filaDe(OF, T, "C26100002");
  if (!f) nota("BUG", "NOVEMBRE DOS no ha arribat a DIC 26");
  else nota("OK", "mogut a DIC 26");
});

for (const a of estat().avisos) nota("BUG", `La fulla marcaria ${a.pestanya}!${a.cela} = ${JSON.stringify(a.valor)}: ${a.motiu}`);
resum();
await browser.close();
