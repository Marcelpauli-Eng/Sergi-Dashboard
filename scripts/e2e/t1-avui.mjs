import { obrir, pas, login, targeta, esperaSync, filaDe, nota, COL, estat, resum, tancarAvisos, ordre } from "./comu.mjs";
const OF = "doc-oficina", T = "DIC 26";
const { browser, page } = await obrir();

await pas(page, "login", async () => { await login(page); nota("OK", "entra amb sergi/4821"); });

await pas(page, "avís de comanda sense tancar (ROSA, fa 3 dies)", async () => {
  const avis = page.getByText("Una comanda sense tancar");
  if (!(await avis.isVisible().catch(() => false))) { nota("BUG", "no surt l'avís de ROSA MARTI, de fa 3 dies sense tancar"); return; }
  nota("OK", "surt l'avís de ROSA MARTI");
  await page.getByRole("button", { name: "Ara no" }).click();
  await page.waitForTimeout(600);
  if (await avis.isVisible().catch(() => false)) nota("BUG", "'Ara no' no tanca l'avís");
});

await pas(page, "avui carrega", async () => {
  for (const c of ["MARIA SOLER", "JULIA CASAS", "ALEJANDRO RUIZ", "MARIA BRICO"]) {
    if (!(await page.getByText(c, { exact: true }).first().isVisible().catch(() => false))) nota("BUG", `${c} (de avui) no surt a Avui`);
  }
  if (await page.getByText("JOAN SERRA", { exact: true }).first().isVisible().catch(() => false)) nota("BUG", "JOAN SERRA és de demà i surt a Avui");
});

await pas(page, "entregar MARIA amb import 45,50", async () => {
  const t = targeta(page, "MARIA SOLER");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await t.getByPlaceholder("0,00").fill("45,50");
  await t.getByRole("button", { name: "Entregat" }).first().click();
  await esperaSync(page, 4000);
  const f = filaDe(OF, T, "C26110001");
  if (f?.[COL("Estat de l'entrega")] !== "Entregat") nota("BUG", `MARIA: Estat a la fulla = ${JSON.stringify(f?.[COL("Estat de l'entrega")])}`);
  else nota("OK", "Estat=Entregat a la fulla");
  if (typeof f?.[COL("Data entrega")] !== "number" || f[COL("Data entrega")] % 1 === 0) nota("BUG", `MARIA: Data entrega sense hora: ${f?.[COL("Data entrega")]}`);
  const imp = estat().docs.get("doc-privat").find((p) => p.title === "Imports").files.find((r) => r[0] === "C26110001");
  if (imp?.[1] !== 45.5) nota("BUG", `import de MARIA al privat = ${JSON.stringify(imp)}`); else nota("OK", "import 45,50 al document privat");
});

await pas(page, "desfer l'entrega de MARIA", async () => {
  const b = page.getByRole("button", { name: /Desfer/ }).first();
  await b.click({ timeout: 5000 });
  await esperaSync(page, 4000);
  const f = filaDe(OF, T, "C26110001");
  if (f?.[COL("Estat de l'entrega")]) nota("BUG", `després de desfer, Estat = ${f[COL("Estat de l'entrega")]}`);
  else nota("OK", "desfet: Estat buit");
  if (f?.[COL("Data entrega")] === "" ) nota("BUG", "després de desfer, MARIA ha perdut el dia de repartiment (Data entrega buida): ja no surt a Avui");
  const imp = estat().docs.get("doc-privat").find((p) => p.title === "Imports").files.find((r) => r[0] === "C26110001");
  if (imp && imp[1] !== "" && imp[1] !== null) nota("BUG", `després de desfer, l'import segueix: ${JSON.stringify(imp)}`);
  if (!(await page.getByText("MARIA SOLER", { exact: true }).first().isVisible().catch(() => false))) nota("BUG", "després de desfer, MARIA no torna a sortir a Avui");
});

await pas(page, "incidència a JULIA", async () => {
  const t = targeta(page, "JULIA CASAS");
  await t.getByRole("button", { name: "Incidència" }).first().click();
  await t.locator("textarea").fill("No hi era ningú");
  await t.getByRole("button", { name: "Guardar incidència" }).click();
  await esperaSync(page, 4000);
  const f = filaDe(OF, T, "C26110002");
  if (f?.[COL("Estat de l'entrega")] !== "Incidencia") nota("BUG", `JULIA: Estat = ${JSON.stringify(f?.[COL("Estat de l'entrega")])}`); else nota("OK", "Estat=Incidencia (opció del desplegable)");
  if (f?.[COL("Incidencia")] !== "No hi era ningú") nota("BUG", `JULIA: nota = ${JSON.stringify(f?.[COL("Incidencia")])}`); else nota("OK", "nota a la columna Incidencia");
});

await pas(page, "ordenar: baixar la primera i que es mantingui en recarregar", async () => {
  const noms = ["MARIA SOLER", "JULIA CASAS", "ALEJANDRO RUIZ", "MARIA BRICO"];
  const abans = await ordre(page, noms);
  await page.getByRole("button", { name: "Baixar" }).first().click();
  await page.waitForTimeout(800);
  const despres = await ordre(page, noms);
  if (JSON.stringify(abans) === JSON.stringify(despres)) nota("BUG", `'Baixar' no canvia l'ordre: ${despres.join(" > ")}`);
  await page.reload({ waitUntil: "networkidle" });
  await esperaSync(page);
  await tancarAvisos(page);
  const recarregat = await ordre(page, noms);
  if (JSON.stringify(recarregat) !== JSON.stringify(despres)) nota("BUG", `l'ordre manual es perd en recarregar: ${recarregat.join(" > ")} (era ${despres.join(" > ")})`);
  else nota("OK", `ordre mantingut: ${recarregat.join(" > ")}`);
});

await pas(page, "generar ruta (ALEJANDRO no té adreça)", async () => {
  await page.getByRole("button", { name: /Generar ruta/ }).first().click();
  await page.waitForTimeout(2500);
  const txt = await page.locator("body").innerText();
  if (/sense adreça|no té adreça|Sense adreça/i.test(txt)) nota("OK", "avisa de comandes sense adreça");
  else nota("INFO", "no avisa de cap comanda sense adreça");
});

const av = estat().avisos;
if (av.length) for (const a of av) nota("BUG", `La fulla marcaria ${a.pestanya}!${a.cela} = ${JSON.stringify(a.valor)}: ${a.motiu}`);
resum();
await browser.close();
