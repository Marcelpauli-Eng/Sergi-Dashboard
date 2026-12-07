/**
 * El buscador de direcciones (Google Places): elegir sugerencias al editar y
 * al crear, que se guarde el punto exacto y que "Navegar" vaya allí.
 */
import { obrir, pas, login, esperaSync, filaDe, nota, COL, estat, resum, tancarAvisos, inici, BASE } from "./comu.mjs";
const OF = "doc-oficina", T = "DIC 26";
const { browser, page } = await obrir();
await login(page); await tancarAvisos(page);

async function editar(text, client) {
  await inici(page);
  await page.getByRole("button", { name: "Cercar comandes" }).first().click();
  await page.getByPlaceholder(/Cerca per comanda/).fill(text);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: new RegExp(client) }).last().click();
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "Editar les dades" }).first().click();
  await page.waitForTimeout(500);
}
/** Escriu al camp d'adreça i tria la sugerència que contingui `opcio`. */
async function triar(escrit, opcio, selector = "#ed-address") {
  const camp = page.locator(selector);
  await camp.fill("");
  await camp.pressSequentially(escrit, { delay: 40 });
  const op = page.getByRole("option", { name: new RegExp(opcio) }).first();
  await op.waitFor({ timeout: 8000 });
  const n = await page.getByRole("option").count();
  nota("INFO", `"${escrit}" → ${n} sugerència(es)`);
  await op.dispatchEvent("mousedown");
  await page.waitForTimeout(1500);
}
/** El punt al qual navegaria la parada, segons el que dóna el servidor. */
async function navUrl(codi) {
  return page.evaluate(async (c) => {
    const m = await (await fetch("/api/manifest")).json();
    return (m.today.stops.find((s) => s.codi === c) ?? {}).navUrl ?? null;
  }, codi);
}
function comprovarPunt(codi, placeId, lat, nom) {
  const f = filaDe(OF, T, codi);
  const val = { adreca: f?.[COL("Adreça")], poble: f?.[COL("Població")], lat: f?.[COL("_lat")], placeId: f?.[COL("_placeId")], precisio: f?.[COL("_precisio")], geo: f?.[COL("_geo")] };
  nota("INFO", `${nom} a la fulla: ${JSON.stringify(val)}`);
  if (val.placeId !== placeId) nota("BUG", `${nom}: _placeId = ${JSON.stringify(val.placeId)}`);
  if (Number(val.lat) !== lat) nota("BUG", `${nom}: _lat = ${JSON.stringify(val.lat)}`);
  if (val.precisio !== "portal") nota("BUG", `${nom}: _precisio = ${JSON.stringify(val.precisio)}`);
  if (!val.geo) nota("BUG", `${nom}: sense _geo, un canvi d'adreça a mà no invalidaria el punt`);
}

await pas(page, "ALEJANDRO (sense adreça): triar 'Avinguda de Montserrat, 10'", async () => {
  await editar("ALEJANDRO", "ALEJANDRO RUIZ");
  await triar("montserrat 10", "Avinguda de Montserrat, 10");
  const adreca = await page.locator("#ed-address").inputValue();
  const poble = await page.getByLabel("Població").inputValue();
  if (adreca !== "Avinguda de Montserrat, 10" || poble !== "08640 Olesa de Montserrat") nota("BUG", `camps després de triar: "${adreca}" / "${poble}"`);
  else nota("OK", "omple adreça i població");
  await page.getByRole("button", { name: "Desar" }).click();
  await esperaSync(page, 3500);
  comprovarPunt("C26110003", "ChIJ-montserrat-10", 41.545, "ALEJANDRO");
  const url = await navUrl("C26110003");
  // Maps va al sitio exacto por su identificador (destination_place_id).
  if (!url || !url.includes("destination_place_id=ChIJ-montserrat-10")) nota("BUG", `Navegar d'ALEJANDRO no va al punt triat: ${url}`);
  else nota("OK", "Navegar va al sitio triat (place_id)");
});

await pas(page, "MARIA (ja tenia punt): triar 'Carrer de l'Estatut, 52' i que es quedi el nou", async () => {
  await editar("MARIA SOLER", "MARIA SOLER");
  await triar("estatut 52", "Estatut, 52");
  await page.getByRole("button", { name: "Desar" }).click();
  await esperaSync(page, 3500);
  comprovarPunt("C26110001", "ChIJ-estatut-52", 41.5214, "MARIA");
  await page.reload({ waitUntil: "networkidle" }); await esperaSync(page, 2500);
  const url = await navUrl("C26110001");
  if (!url || !url.includes("destination_place_id=ChIJ-estatut-52")) nota("BUG", `després de sincronitzar, Navegar de MARIA no va al punt triat: ${url}`);
  else nota("OK", "Navegar de MARIA va al punt nou, també després de sincronitzar");
});

await pas(page, "triar i després retocar el text a mà: ja no es fa servir el punt triat", async () => {
  await editar("JULIA", "JULIA CASAS");
  await triar("major 3", "Carrer Major, 3");
  const camp = page.locator("#ed-address");
  await camp.fill("Carrer Major, 30");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Desar" }).click();
  await esperaSync(page, 3500);
  const f = filaDe(OF, T, "C26110002");
  if (f?.[COL("_placeId")] === "ChIJ-major-3") nota("BUG", "ha guardat el punt del número 3 per a l'adreça 'Carrer Major, 30'");
  else nota("OK", `no guarda el punt del 3 (precisió ara: ${JSON.stringify(f?.[COL("_precisio")])})`);
});

await pas(page, "un negoci: 'Bricomart' porta el nom davant", async () => {
  await editar("ROSA", "ROSA MARTI");
  await triar("bricomart", "Bricomart");
  const adreca = await page.locator("#ed-address").inputValue();
  nota(adreca.startsWith("Bricomart Sant Boi,") ? "OK" : "BUG", `adreça d'un negoci: "${adreca}"`);
  await page.getByRole("button", { name: "Cancel·lar" }).first().click().catch(() => {});
});

await pas(page, "menys de 3 lletres i una adreça que no existeix: cap sugerència, i es pot escriure", async () => {
  await editar("ROSA", "ROSA MARTI");
  const camp = page.locator("#ed-address");
  await camp.fill(""); await camp.pressSequentially("ca", { delay: 40 }); await page.waitForTimeout(1200);
  if (await page.getByRole("option").count()) nota("BUG", "amb 2 lletres ja surten sugerències (cada una es paga)");
  await camp.fill(""); await camp.pressSequentially("carrer inventat 999 zzz", { delay: 20 }); await page.waitForTimeout(1500);
  if (await page.getByRole("option").count()) nota("BUG", "una adreça que no existeix dóna sugerències");
  if ((await camp.inputValue()) !== "carrer inventat 999 zzz") nota("BUG", "no deixa escriure-la a mà");
  else nota("OK", "sense sugerències, el camp funciona com un text");
  await page.getByRole("button", { name: "Cancel·lar" }).first().click().catch(() => {});
});

await pas(page, "comanda nova triant 'Carrer Nou' de Terrassa (sense número)", async () => {
  await page.goto(BASE + "/nova-comanda", { waitUntil: "networkidle" });
  await page.locator("#comanda").fill("C26119999");
  await page.locator("#customer").fill("NOVA AMB LLOC");
  await triar("carrer nou terrassa", "Carrer Nou", "#address");
  await page.getByRole("button", { name: "Crear comanda" }).click();
  await page.waitForTimeout(4000);
  comprovarPunt("C26119999", "ChIJ-nou-terrassa", 41.5617, "la nova");
});

for (const a of estat().avisos) nota("BUG", `La fulla marcaria ${a.pestanya}!${a.cela} = ${JSON.stringify(a.valor)}: ${a.motiu}`);
resum();
await browser.close();
