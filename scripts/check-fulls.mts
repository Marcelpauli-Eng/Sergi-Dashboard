/**
 * Pruebas de los fulls contra un Google Sheets de mentira.
 *
 *   npm run check:fulls
 *
 * Ejecuta el código de verdad de lib/sheets —crear el mes, leer, crear y
 * mover comandas, cambiar el número— sobre `SimuladorSheets`, con pestañas
 * creadas, borradas y añadidas a mano como lo haría la oficina. No sustituye
 * probar contra Google: lo que el simulador no imita (tablas, formato) no lo
 * puede ver.
 *
 * Necesita `tsx` y la condición react-server ("server-only"): lib/sheets
 * importa sin extensión, que Node solo no resuelve.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { JWT } from "google-auth-library";
import { SimuladorSheets } from "./simulador-sheets.mts";

// ── Entorno: un documento de la oficina, uno privado y uno de cliente ──────
const OFICINA = "doc-oficina";
const PRIVAT = "doc-privat";
const BRICO = "doc-brico";
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
Object.assign(process.env, {
  GOOGLE_SERVICE_ACCOUNT_EMAIL: "proves@exemple.iam.gserviceaccount.com",
  GOOGLE_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  GOOGLE_SHEET_ID: OFICINA,
  GOOGLE_SHEET_ID_FACTURAS: PRIVAT,
  GOOGLE_SHEET_NOM: "Winkaplast",
  GOOGLE_MAPS_API_KEY: "fals",
  DEPOT_ADDRESS: "Nau",
  BUSINESS_TIMEZONE: "Europe/Madrid",
});
// Ni token de verdad ni red: el JWT contesta solo.
JWT.prototype.getAccessToken = async () => ({ token: "fals", res: null });

const sim = new SimuladorSheets();
globalThis.fetch = sim.fetch as typeof fetch;

const sheets = await import("../lib/sheets/index.ts");
const { oblidarPestanyes } = await import("../lib/sheets/api.ts");
const { oblidarBosses } = await import("../lib/sheets/bosses.ts");
const { seguentFull, esPotCrear, fullsDelSelector } = await import("../lib/sheet-tab.ts");
const { today } = await import("../lib/dates.ts");
const { buildManifest } = await import("../lib/manifest.ts");

const AVUI = today("Europe/Madrid").slice(0, 7);

// ── Las hojas, como son ────────────────────────────────────────────────────
const CAP = [
  "Data", "Client", "Adreça", "Població", "Telèfon", "Mides", "Nº Comanda",
  "Cost despesa Winka", "Prioritat", "Estat de l'entrega", "Column 13", "Data entrega",
  "Comentaris/Observacions", "Incidencia", "_lat", "_lng", "_geo", "_placeId", "_precisio",
];
const fila = (codi: string, client: string, dia = "") => {
  const f: unknown[] = Array(CAP.length).fill("");
  f[0] = "25/11/2026";
  f[1] = client;
  f[2] = `Carrer ${client}, 1`;
  f[3] = "08001 Barcelona";
  f[6] = codi;
  f[11] = dia;
  return f;
};

function muntar() {
  sim.docs.clear();
  sim.crides = [];
  sim.quota429 = 0;
  sim.fallarSi = null;
  oblidarPestanyes();
  oblidarBosses();
  sim.doc(OFICINA, [
    { title: "OCT 26", files: [CAP, fila("C1", "OCTUBRE")] },
    { title: "NOV 26", files: [CAP, fila("C2", "NOVEMBRE"), fila("C3", "NOVEMBRE 2")] },
    // El DIC 26 de verdad: fila 1 en blanco y los títulos en la 2.
    { title: "DIC 26", files: [[], CAP, fila("D1", "MARIA"), fila("D2", "JULIA"), fila("D3", "ALEJANDRO")] },
  ]);
  sim.doc(PRIVAT, [
    {
      title: "Clients",
      files: [
        ["Codi", "Nom", "NIF", "Adreça", "CP", "Població", "Província", "Full"],
        ["BRI", "Bricomuebles", "B1", "C/ X", "08000", "Bcn", "Bcn", BRICO],
      ],
    },
    { title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"]] },
  ]);
  sim.doc(BRICO, [{ title: "NOV 26", files: [CAP, fila("B1", "BRICO NOV")] }]);
}

// ── Mini corredor: sigue aunque una falle, para verlas todas ───────────────
const fallades: string[] = [];
async function prova(nom: string, fn: () => Promise<void>) {
  muntar();
  try {
    await fn();
    console.log(`  ✓ ${nom}`);
  } catch (error) {
    fallades.push(nom);
    console.log(`  ✗ ${nom}\n      ${String(error instanceof Error ? error.message : error).split("\n").join("\n      ")}`);
  }
}
async function falla(fn: () => Promise<unknown>, conte: RegExp) {
  await assert.rejects(fn, (e: Error) => {
    assert.match(e.message, conte);
    return true;
  });
}
const titols = (doc: string) => sim.pestanyes(doc).map((p) => p.title);
/** El mes que ofrece el botón, como lo calcula la ruta. */
async function nouDelBoto() {
  const pla = seguentFull(await sheets.listSheetTabs());
  return pla && esPotCrear(pla.nom, AVUI) ? pla : null;
}

console.log(`Fulls contra el simulador (avui ${AVUI}):`);

// ── Crear el mes ───────────────────────────────────────────────────────────
await prova("el botó ofereix GEN 27 copiant DIC 26", async () => {
  assert.deepEqual(await nouDelBoto(), { nom: "GEN 27", de: "DIC 26" });
});

await prova("crear GEN 27: al costat de DIC 26, títols a la fila 1, sense comandes", async () => {
  await sheets.crearSeguentFull("GEN 27");
  assert.deepEqual(titols(OFICINA), ["OCT 26", "NOV 26", "DIC 26", "GEN 27"]);
  const gen = sim.valors(OFICINA, "GEN 27");
  assert.deepEqual(gen[0], CAP, "títols a la fila 1");
  assert.equal(gen.slice(1).flat().filter((v) => v !== "").length, 0, "cap dada sota els títols");
  assert.equal(sim.pestanya(OFICINA, "GEN 27")!.congelades, 1);
  // El de origen, intacto.
  const dic = sim.valors(OFICINA, "DIC 26");
  assert.equal(dic.length, 5);
  assert.equal(dic[2][1], "MARIA");
});

await prova("el GEN 27 creat es llegeix: 0 comandes, títols a la 1", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const s = await sheets.readSheet("GEN 27");
  assert.equal(s.orders.length, 0);
  assert.equal(s.filaTitols, 1);
});

await prova("doble toc: el segon no crea res i ho diu clar", async () => {
  await sheets.crearSeguentFull("GEN 27");
  await falla(() => sheets.crearSeguentFull("GEN 27"), /GEN 27/);
  assert.equal(titols(OFICINA).filter((t) => t === "GEN 27").length, 1);
  assert.equal(titols(OFICINA).length, 4);
});

await prova("dos toc alhora (dos mòbils): només un GEN 27", async () => {
  const r = await Promise.allSettled([sheets.crearSeguentFull("GEN 27"), sheets.crearSeguentFull("GEN 27")]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1, JSON.stringify(r.map((x) => x.status)));
  assert.equal(titols(OFICINA).filter((t) => t === "GEN 27").length, 1);
  // I el que es va crear és bo, no l'han buidat dues vegades a mitges.
  assert.deepEqual(sim.valors(OFICINA, "GEN 27")[0], CAP);
});

await prova("creat GEN 27, el botó ja no ofereix FEB 27 (massa d'hora)", async () => {
  await sheets.crearSeguentFull("GEN 27");
  assert.equal(await nouDelBoto(), null);
  await falla(() => sheets.crearSeguentFull("FEB 27"), /d'hora/);
});

await prova("la llista del selector inclou el nou mes just creat", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const tabs = fullsDelSelector(await sheets.listSheetTabs(), AVUI);
  assert.ok(tabs.includes("GEN 27"), tabs.join(","));
});

// ── Pestañas que la oficina toca a mano ────────────────────────────────────
await prova("l'oficina esborra GEN 27 i el torna a crear des de l'app", async () => {
  await sheets.crearSeguentFull("GEN 27");
  sim.esborrarPestanya(OFICINA, "GEN 27");
  assert.deepEqual(await nouDelBoto(), { nom: "GEN 27", de: "DIC 26" }, "després d'esborrar-lo, torna a oferir-lo");
  await sheets.crearSeguentFull("GEN 27");
  assert.deepEqual(titols(OFICINA), ["OCT 26", "NOV 26", "DIC 26", "GEN 27"]);
});

await prova("l'oficina esborra GEN 27 mentre el mòbil el té triat: avís entenedor", async () => {
  await sheets.crearSeguentFull("GEN 27");
  sim.esborrarPestanya(OFICINA, "GEN 27");
  await falla(() => sheets.readSheet("GEN 27"), /GEN 27/);
});

await prova("l'oficina crea GEN 27 a mà, buit del tot: es llegeix i rep títols", async () => {
  sim.afegirPestanya(OFICINA, "GEN 27");
  const s = await sheets.readSheet("GEN 27");
  assert.equal(s.orders.length, 0);
  assert.deepEqual(sim.valors(OFICINA, "GEN 27")[0], CAP);
});

await prova("l'oficina crea 'Copia de DIC 26': el botó segueix oferint GEN 27", async () => {
  sim.afegirPestanya(OFICINA, "Copia de DIC 26", sim.valors(OFICINA, "DIC 26"), 3);
  assert.deepEqual(await nouDelBoto(), { nom: "GEN 27", de: "DIC 26" });
  await sheets.crearSeguentFull("GEN 27");
  assert.ok(titols(OFICINA).includes("GEN 27"));
});

await prova("l'oficina mou DIC 26 al principi: es copia igualment el desembre", async () => {
  sim.esborrarPestanya(OFICINA, "DIC 26");
  sim.afegirPestanya(OFICINA, "DIC 26", [[], CAP, fila("D1", "MARIA")], 0);
  await sheets.crearSeguentFull("GEN 27");
  const t = titols(OFICINA);
  assert.equal(t.indexOf("GEN 27"), t.indexOf("DIC 26") + 1, t.join(","));
  assert.deepEqual(sim.valors(OFICINA, "GEN 27")[0], CAP);
});

await prova("un 'Resum' al final no fa nosa", async () => {
  sim.afegirPestanya(OFICINA, "Resum", [["Total", 3]]);
  assert.deepEqual(await nouDelBoto(), { nom: "GEN 27", de: "DIC 26" });
  await sheets.crearSeguentFull("GEN 27");
  const t = titols(OFICINA);
  assert.equal(t.indexOf("GEN 27"), t.indexOf("DIC 26") + 1, t.join(","));
});

await prova("sense desembre (l'oficina se'l va oblidar): ofereix el que falta", async () => {
  sim.esborrarPestanya(OFICINA, "DIC 26");
  const pla = await nouDelBoto();
  assert.equal(pla?.de, "NOV 26");
  assert.ok(pla && /^(DES|DIC) 26$/.test(pla.nom), pla?.nom);
  await sheets.crearSeguentFull(pla!.nom);
  assert.deepEqual(sim.valors(OFICINA, pla!.nom)[0], CAP);
});

await prova("Google falla en crear-lo: no queda res a mitges i es pot tornar a provar", async () => {
  // Abans eren dues crides (duplicar i buidar) i un error entre elles deixava
  // un GEN 27 amb les comandes de desembre. Ara és una sola petició: o tot o res.
  sim.fallarSi = (metode, ruta) => metode === "POST" && ruta.endsWith(":batchUpdate");
  await assert.rejects(() => sheets.crearSeguentFull("GEN 27"));
  sim.fallarSi = null;
  assert.ok(!titols(OFICINA).includes("GEN 27"), titols(OFICINA).join(","));
  await sheets.crearSeguentFull("GEN 27");
  assert.deepEqual(sim.valors(OFICINA, "GEN 27")[0], CAP);
  assert.equal(sim.valors(OFICINA, "GEN 27").flat().filter((v) => v === "MARIA").length, 0);
});

await prova("crear-lo és UNA sola petició d'escriptura a Google", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const escriptures = sim.crides.filter((c) => c.metode !== "GET");
  assert.equal(escriptures.length, 1, JSON.stringify(escriptures));
});

await prova("un mes sense títols no es copia", async () => {
  sim.esborrarPestanya(OFICINA, "DIC 26");
  sim.afegirPestanya(OFICINA, "DIC 26", []);
  await falla(() => sheets.crearSeguentFull("GEN 27"), /títols/);
  assert.ok(!titols(OFICINA).includes("GEN 27"));
});

await prova("Google diu 429 dues vegades: es reintenta i es crea", async () => {
  sim.quota429 = 2;
  await sheets.crearSeguentFull("GEN 27");
  assert.ok(titols(OFICINA).includes("GEN 27"));
});

// ── Trabajar en el mes nuevo ───────────────────────────────────────────────
await prova("crear una comanda a GEN 27 i llegir-la", async () => {
  await sheets.crearSeguentFull("GEN 27");
  await sheets.crearComanda({ id: "G1", customer: "GENER", address: "C/ Gener 1" }, "GEN 27");
  const s = await sheets.readSheet("GEN 27");
  assert.deepEqual(s.orders.map((o) => o.codi), ["G1"]);
  assert.equal(s.orders[0].rowNumber, 2);
});

await prova("crear una comanda a DIC 26 (títols a la 2) no trepitja res", async () => {
  await sheets.crearComanda({ id: "D9", customer: "NOVA", address: "C/ Nova 9" }, "DIC 26");
  const s = await sheets.readSheet("DIC 26");
  assert.deepEqual(s.orders.map((o) => o.codi), ["D1", "D2", "D3", "D9"]);
  assert.deepEqual(sim.valors(OFICINA, "DIC 26")[1], CAP, "els títols segueixen a la fila 2");
});

await prova("moure dues comandes de DIC 26 (fila 2) a GEN 27 (fila 1)", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const r = await sheets.moureComandes(["D1", "D3"], "GEN 27", "DIC 26");
  assert.deepEqual(r.mogudes.sort(), ["D1", "D3"]);
  const gen = await sheets.readSheet("GEN 27");
  assert.deepEqual(gen.orders.map((o) => o.customer).sort(), ["ALEJANDRO", "MARIA"]);
  const dic = await sheets.readSheet("DIC 26");
  assert.deepEqual(dic.orders.map((o) => o.codi), ["D2"]);
  assert.deepEqual(sim.valors(OFICINA, "DIC 26")[1], CAP);
});

await prova("moure al revés: de GEN 27 a DIC 26", async () => {
  await sheets.crearSeguentFull("GEN 27");
  await sheets.crearComanda({ id: "G1", customer: "GENER", address: "C/ Gener 1" }, "GEN 27");
  await sheets.moureComandes(["G1"], "DIC 26", "GEN 27");
  const dic = await sheets.readSheet("DIC 26");
  assert.ok(dic.orders.some((o) => o.codi === "G1" && o.customer === "GENER"));
  assert.equal((await sheets.readSheet("GEN 27")).orders.length, 0);
});

await prova("marcar entregada una comanda de DIC 26 escriu a la seva fila", async () => {
  const r = await sheets.writeDeliveries(
    [{ clientId: "x", orderId: "D2", status: "entregado", recordedAt: new Date().toISOString() }],
    "DIC 26",
  );
  assert.deepEqual(r.applied, ["D2"]);
  const files = sim.valors(OFICINA, "DIC 26");
  const estat = CAP.indexOf("Estat de l'entrega");
  assert.match(String(files[3][estat]), /Entregat/i, `fila 4: ${JSON.stringify(files[3])}`);
  assert.equal(files[2][estat] ?? "", "", "la de MARIA no");
});

// ── La bossa del cliente sigue al mes nuevo ────────────────────────────────
await prova("triat GEN 27, la bossa de Bricomuebles crea el seu GEN 27", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const [, brico] = await sheets.origens();
  assert.equal(brico?.nom, "Bricomuebles");
  const s = await sheets.readSheet("GEN 27", brico);
  assert.equal(s.sheetTab, "GEN 27");
  assert.ok(titols(BRICO).includes("GEN 27"), titols(BRICO).join(","));
  assert.deepEqual(sim.valors(BRICO, "GEN 27")[0], CAP);
});

// ── La sincronización entera, como la pide el móvil ────────────────────────
await prova("sincronitzar sense triar full (desembre): surten les de DIC 26 i les de Bricomuebles", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const m = await buildManifest("sergi", "Sergi");
  assert.equal(m.sheetTab, "DIC 26");
  const clients = m.today.stops.map((s) => s.customer).sort();
  assert.ok(clients.includes("MARIA"), clients.join(","));
  assert.deepEqual(m.origens?.map((o) => o.error ?? "ok"), ["ok", "ok"]);
});

await prova("sincronitzar amb GEN 27 triat: buit però sense errors", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const m = await buildManifest("sergi", "Sergi", "GEN 27");
  assert.equal(m.sheetTab, "GEN 27");
  assert.equal(m.today.stops.length, 0);
  assert.deepEqual(m.origens?.map((o) => o.error ?? "ok"), ["ok", "ok"]);
});

await prova("la comanda de Bricomuebles porta la bossa al costat", async () => {
  await sheets.crearComanda({ id: "B5", customer: "MARIA", address: "C/ Estatut 52" }, "NOV 26", null, (await sheets.origens())[1]);
  const m = await buildManifest("sergi", "Sergi", "NOV 26");
  const b5 = m.today.stops.find((s) => s.codi === "B5");
  assert.equal(b5?.bossa, "Bricomuebles");
  assert.equal(m.today.stops.find((s) => s.codi === "C2")?.bossa, undefined);
});

await prova("l'oficina esborra el full triat: el missatge diu què fer", async () => {
  await sheets.crearSeguentFull("GEN 27");
  sim.esborrarPestanya(OFICINA, "GEN 27");
  await assert.rejects(
    () => buildManifest("sergi", "Sergi", "GEN 27"),
    (e: Error) => {
      assert.doesNotMatch(e.message, /respondió|Unable to parse/, `missatge cru: ${e.message}`);
      assert.match(e.message, /GEN 27/);
      return true;
    },
  );
});

await prova("l'oficina esborra DIC 26 en ple mes: avisa una vegada i després llegeix NOV 26", async () => {
  await buildManifest("sergi", "Sergi"); // la llista de pestanyes queda guardada amb DIC 26
  sim.esborrarPestanya(OFICINA, "DIC 26");
  await assert.rejects(() => buildManifest("sergi", "Sergi"), /DIC 26/);
  const m = await buildManifest("sergi", "Sergi");
  assert.equal(m.sheetTab, "NOV 26");
});

await prova("Bricomuebles esborra el seu GEN 27: com a molt un avís, i es torna a crear", async () => {
  await sheets.crearSeguentFull("GEN 27");
  await buildManifest("sergi", "Sergi", "GEN 27");
  assert.ok(titols(BRICO).includes("GEN 27"));
  sim.esborrarPestanya(BRICO, "GEN 27");
  const primer = await buildManifest("sergi", "Sergi", "GEN 27");
  // Si avisa, que s'entengui; sovint ni avisa, el torna a crear de seguida.
  if (primer.origens?.[1].error) assert.match(primer.origens[1].error, /GEN 27/);
  const segon = await buildManifest("sergi", "Sergi", "GEN 27");
  assert.equal(segon.origens?.[1].error, undefined, segon.origens?.[1].error);
  assert.ok(titols(BRICO).includes("GEN 27"));
});

await prova("dos mòbils sincronitzen GEN 27 alhora: Bricomuebles en té un, amb títols", async () => {
  await sheets.crearSeguentFull("GEN 27");
  await Promise.all([buildManifest("sergi", "Sergi", "GEN 27"), buildManifest("sergi", "Sergi", "GEN 27")]);
  assert.equal(titols(BRICO).filter((t) => t === "GEN 27").length, 1);
  assert.deepEqual(sim.valors(BRICO, "GEN 27")[0], CAP);
});

await prova("esborrar un mes del mig (OCT 26) no canvia res del botó", async () => {
  sim.esborrarPestanya(OFICINA, "OCT 26");
  assert.deepEqual(await nouDelBoto(), { nom: "GEN 27", de: "DIC 26" });
  await sheets.crearSeguentFull("GEN 27");
  assert.deepEqual(titols(OFICINA), ["NOV 26", "DIC 26", "GEN 27"]);
});

// ── Cambiar el número de comanda ───────────────────────────────────────────
await prova("canviar el número: la fila canvia i l'import va al número nou", async () => {
  await sheets.writeImportes([{ orderId: "D1", price: 42.5, sheetTab: "DIC 26" }]);
  await sheets.actualitzarComanda("D1", {}, "DIC 26", null, "D100");
  const s = await sheets.readSheet("DIC 26");
  assert.deepEqual(s.orders.map((o) => o.codi), ["D100", "D2", "D3"]);
  const imports = await sheets.readImportes();
  assert.equal(imports.get("D100"), 42.5);
  assert.equal(imports.get("D1"), undefined);
});

await prova("canviar a un número que ja hi és: no", async () => {
  await falla(() => sheets.actualitzarComanda("D1", {}, "DIC 26", null, "D2"), /Ja hi ha/);
});

await prova("canviar el número d'una comanda amb dues parts: no", async () => {
  await sheets.crearComanda({ id: "D2", customer: "JULIA", address: "C/ Julia", afegirPart: true }, "DIC 26");
  await falla(() => sheets.actualitzarComanda("D2", {}, "DIC 26", null, "D200"), /parts/);
});

await prova("canviar el número d'una comanda de Bricomuebles: l'id porta la bossa", async () => {
  const [, brico] = await sheets.origens();
  const abans = await sheets.readSheet("NOV 26", brico);
  const id = abans.orders[0].id;
  await sheets.writeImportes([{ orderId: id, price: 10, sheetTab: "NOV 26" }]);
  await sheets.actualitzarComanda(id, {}, "NOV 26", null, "B9");
  const despres = await sheets.readSheet("NOV 26", brico);
  assert.equal(despres.orders[0].codi, "B9");
  assert.equal((await sheets.readImportes()).get(despres.orders[0].id), 10);
});

console.log(
  fallades.length === 0
    ? "✓ scripts/check-fulls.mts — fulls contra el simulador"
    : `\n✗ ${fallades.length} fallades:\n  - ${fallades.join("\n  - ")}`,
);
if (fallades.length > 0) process.exit(1);
