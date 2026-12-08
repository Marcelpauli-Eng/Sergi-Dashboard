/**
 * Pruebas de los fulls contra un Google Sheets de mentira.
 *
 *   npm run check:fulls
 *
 * Ejecuta el código de verdad de lib/sheets —crear el mes, leer, crear y
 * mover comandas, cambiar el número— sobre `SimuladorSheets`, con pestañas
 * creadas, borradas y añadidas a mano como lo haría la oficina. No sustituye
 * probar contra Google: el simulador imita las reglas de tablas, formato y
 * fechas que se han comprobado en una copia de la hoja de verdad (ver la
 * cabecera de `simulador-sheets.mts`), y nada más.
 *
 * Necesita `tsx` y la condición react-server ("server-only"): lib/sheets
 * importa sin extensión, que Node solo no resuelve.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { JWT } from "google-auth-library";
import { SimuladorSheets, serial, type Taula } from "./simulador-sheets.mts";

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

/** Las columnas, por su título. */
const COL = (nom: string) => CAP.indexOf(nom);
/**
 * El desplegable de Estat de la oficina, leído de la hoja de verdad (todas las
 * tablas desde GEN 26 lo tienen igual). "Incidencia", sin acento.
 */
const ESTATS = ["Pendent", "Incidencia", "Entregat", "En curs"];
/** El de Prioritat, igual. */
const PRIORITATS = ["Urgent", "Normal", "P2", "P3"];
/** La tabla de la oficina llega hasta "Comentaris/Observacions" (columna M). */
const COLS_TAULA = CAP.indexOf("Comentaris/Observacions") + 1;

/**
 * La tabla del DIC 26, como es (exportada de la hoja de verdad): de A a M,
 * Data y Data entrega de tipo fecha, Estat y Prioritat con desplegable, y
 * filas vacías al final. Las columnas de la app (Incidencia, _lat… _precisio)
 * quedan FUERA de la tabla, a su derecha. Aquí los títulos van en la fila 2,
 * como estaba el día 1.
 */
const TAULA_DIC: Taula = {
  nom: "Taula1",
  fila: 1,
  fi: 22,
  col: 0,
  columnes: CAP.slice(0, COLS_TAULA).map((nom) =>
    nom === "Data" || nom === "Data entrega"
      ? { tipus: "DATA" as const }
      : nom === "Estat de l'entrega"
        ? { tipus: "DESPLEGABLE" as const, opcions: ESTATS }
        : nom === "Prioritat"
          ? { tipus: "DESPLEGABLE" as const, opcions: PRIORITATS }
          : { tipus: "TEXT" as const },
  ),
  colors: { capcalera: "#5b5fc7", bandes: ["#ffffff", "#eef0fb"] },
};
const MORAT = "#cfe2f3";

function muntar() {
  sim.docs.clear();
  sim.avisos = [];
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
  // DIC 26 es una tabla, con la fecha como número (la oficina la teclea).
  sim.posarTaula(OFICINA, "DIC 26", TAULA_DIC);
  for (const f of sim.valors(OFICINA, "DIC 26").slice(2)) f[COL("Data")] = serial(2026, 11, 25);
  // Y, como en la de verdad, todas sus filas —también las vacías del final—
  // con formato de fecha "d/MM/yyyy" en Data y Data entrega.
  for (const c of [COL("Data"), COL("Data entrega")]) {
    sim.posarFormat(OFICINA, "DIC 26", [TAULA_DIC.fila + 1, TAULA_DIC.fi], [c, c + 1], { numero: "DATA" });
  }
  // NOV 26, una hoja normal: títulos con color y negrita, fechas con formato
  // de fecha y el desplegable de Estat, en las 30 primeras filas.
  sim.posarFormat(OFICINA, "NOV 26", [0, 1], [0, CAP.length], { fons: MORAT, negreta: true });
  for (const c of [COL("Data"), COL("Data entrega")]) sim.posarFormat(OFICINA, "NOV 26", [1, 30], [c, c + 1], { numero: "DATA" });
  sim.posarDesplegable(OFICINA, "NOV 26", [1, 30], COL("Estat de l'entrega"), ESTATS);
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
/** Que Google no haya marcado nada de lo que ha escrito la app. */
function senseAvisos() {
  assert.deepEqual(sim.avisos, [], JSON.stringify(sim.avisos, null, 1));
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

// ── Tablas, formato, desplegables y fechas ─────────────────────────────────
await prova("GEN 27 copiat de la taula de DIC 26: taula a la fila 1, mateixos tipus i colors", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const [taula] = sim.taules(OFICINA, "GEN 27");
  assert.ok(taula, "GEN 27 no té taula");
  assert.equal(taula.fila, 0, "els títols de la taula, a la fila 1");
  assert.equal(taula.fi - taula.fila - 1, 20, "les mateixes 20 files de dades, buides");
  assert.deepEqual(taula.columnes, TAULA_DIC.columnes);
  assert.deepEqual(taula.colors, TAULA_DIC.colors);
  assert.notEqual(taula.nom, "Taula1", "dues taules no es poden dir igual");
  // La de DIC 26, intacta.
  const [dic] = sim.taules(OFICINA, "DIC 26");
  assert.deepEqual([dic.fila, dic.fi, dic.nom], [1, 22, "Taula1"]);
});

await prova("GEN 27 copiat d'un mes sense taula: es queden colors, format de data i desplegable", async () => {
  sim.esborrarPestanya(OFICINA, "DIC 26");
  sim.afegirPestanya(OFICINA, "DIC 26", [CAP, fila("D1", "MARIA")]);
  sim.posarFormat(OFICINA, "DIC 26", [0, 1], [0, CAP.length], { fons: MORAT, negreta: true });
  sim.posarFormat(OFICINA, "DIC 26", [1, 30], [COL("Data"), COL("Data") + 1], { numero: "DATA" });
  sim.posarDesplegable(OFICINA, "DIC 26", [1, 30], COL("Estat de l'entrega"), ESTATS);
  await sheets.crearSeguentFull("GEN 27");
  assert.deepEqual(sim.format(OFICINA, "GEN 27", 0, 0), { fons: MORAT, negreta: true }, "color dels títols");
  assert.equal(sim.format(OFICINA, "GEN 27", 1, COL("Data"))?.numero, "DATA", "format de data a la fila buidada");
  assert.deepEqual(sim.desplegable(OFICINA, "GEN 27", 1, COL("Estat de l'entrega")), ESTATS);
  assert.equal(sim.valors(OFICINA, "GEN 27")[1].filter((v) => v !== "").length, 0);
});

await prova("comanda nova a GEN 27: dins la taula, i la data com a data", async () => {
  await sheets.crearSeguentFull("GEN 27");
  const abans = sim.taules(OFICINA, "GEN 27")[0].fi;
  await sheets.crearComanda({ id: "G1", customer: "GENER", address: "C/ Gener 1" }, "GEN 27");
  const [taula] = sim.taules(OFICINA, "GEN 27");
  // A la primera fila preparada, sota els títols: no cal allargar res.
  assert.equal(taula.fi, abans, "la taula ja tenia la fila");
  assert.equal(sim.valors(OFICINA, "GEN 27")[1][COL("Client")], "GENER");
  assert.equal(typeof sim.valors(OFICINA, "GEN 27")[1][COL("Data")], "number", "la data, guardada com a data");
  senseAvisos();
  const [g1] = (await sheets.readSheet("GEN 27")).orders;
  assert.equal(g1.creationDate, today("Europe/Madrid"));
});

await prova("marcar entregada a GEN 27: Estat del desplegable i hora llegible", async () => {
  await sheets.crearSeguentFull("GEN 27");
  await sheets.crearComanda({ id: "G1", customer: "GENER", address: "C/ Gener 1" }, "GEN 27");
  const hora = new Date("2026-12-01T09:58:00Z").toISOString();
  await sheets.writeDeliveries([{ clientId: "x", orderId: "G1", status: "entregado", recordedAt: hora }], "GEN 27");
  const fila2 = sim.valors(OFICINA, "GEN 27")[1];
  assert.equal(fila2[COL("Estat de l'entrega")], "Entregat");
  assert.equal(typeof fila2[COL("Data entrega")], "number", "dia i hora, guardats com a data");
  senseAvisos();
  const [g1] = (await sheets.readSheet("GEN 27")).orders;
  assert.equal(g1.deliveredTime, "10:58");
});

await prova("marcar una incidència: \"Incidencia\" és una opció del desplegable", async () => {
  await sheets.writeDeliveries(
    [{ clientId: "x", orderId: "D2", status: "incidencia", note: "No hi era", recordedAt: new Date().toISOString() }],
    "DIC 26",
  );
  senseAvisos();
});

await prova("posar dia a una comanda (calendari): es guarda com a data", async () => {
  await sheets.writeDeliveries([{ clientId: "x", orderId: "D1", type: "date", date: "2026-12-03", recordedAt: new Date().toISOString() }], "DIC 26");
  senseAvisos();
  const d1 = (await sheets.readSheet("DIC 26")).orders.find((o) => o.codi === "D1");
  assert.equal(d1?.date, "2026-12-03");
});

await prova("moure de la taula de DIC 26 a la de GEN 27: les dates segueixen sent dates", async () => {
  await sheets.crearSeguentFull("GEN 27");
  await sheets.moureComandes(["D1"], "GEN 27", "DIC 26");
  const fila2 = sim.valors(OFICINA, "GEN 27")[1];
  assert.equal(fila2[COL("Client")], "MARIA");
  assert.equal(fila2[COL("Data")], serial(2026, 11, 25), "la mateixa data, no un text");
  senseAvisos();
  assert.ok(sim.taules(OFICINA, "GEN 27")[0].fi > 1, "la fila és dins la taula");
});

await prova("moure d'un mes normal (NOV 26) a la taula de GEN 27", async () => {
  await sheets.crearSeguentFull("GEN 27");
  sim.valors(OFICINA, "NOV 26")[1][COL("Data")] = serial(2026, 11, 3);
  await sheets.moureComandes(["C2"], "GEN 27", "NOV 26");
  assert.equal(sim.valors(OFICINA, "GEN 27")[1][COL("Data")], serial(2026, 11, 3));
  senseAvisos();
});

await prova("canviar el número d'una comanda de la taula: cap avís", async () => {
  await sheets.actualitzarComanda("D1", { phone: "600 00 00 00" }, "DIC 26", null, "D100");
  senseAvisos();
  assert.equal(sim.valors(OFICINA, "DIC 26")[2][COL("Nº Comanda")], "D100");
});

await prova("25 comandes noves a GEN 27: totes dins la taula", async () => {
  await sheets.crearSeguentFull("GEN 27");
  for (let i = 1; i <= 25; i++) {
    await sheets.crearComanda({ id: `G${i}`, customer: `CLIENT ${i}`, address: "C/ Gener 1" }, "GEN 27");
  }
  senseAvisos();
  const [taula] = sim.taules(OFICINA, "GEN 27");
  assert.ok(taula.fi >= 26, `la taula acaba a la fila ${taula.fi}`);
  assert.equal((await sheets.readSheet("GEN 27")).orders.length, 25);
});

await prova("l'oficina deixa 3 files buides i en Sergi n'afegeix 10 que faltaven: totes dins", async () => {
  // Com a la fulla de veritat: la taula acaba 3 files més avall que l'última comanda.
  const dic = sim.valors(OFICINA, "DIC 26");
  for (let f = 5; f < 19; f++) dic[f] = fila(`O${f}`, `OFICINA ${f}`);
  for (let i = 1; i <= 10; i++) {
    await sheets.crearComanda({ id: `F${i}`, customer: `FALTAVA ${i}`, address: "C/ Falta 1" }, "DIC 26");
  }
  senseAvisos();
  const [taula] = sim.taules(OFICINA, "DIC 26");
  assert.equal(taula.fi - 19, 3 + 10, "les 3 buides hi segueixen, i les 10 noves a sobre");
});

await prova("l'oficina omple TOTES les files buides de la taula i l'app n'afegeix una: queda dins", async () => {
  // Vist en una còpia de la fulla de veritat: Google allarga la taula.
  const dic = sim.valors(OFICINA, "DIC 26");
  for (let f = 5; f < 22; f++) dic[f] = fila(`O${f}`, `OFICINA ${f}`);
  await sheets.crearComanda({ id: "D99", customer: "APP", address: "C/ App 1" }, "DIC 26");
  senseAvisos();
  assert.equal(sim.taules(OFICINA, "DIC 26")[0].fi, 23);
  assert.equal(sim.format(OFICINA, "DIC 26", 22, COL("Data"))?.numero, "DATA", "la data, amb format");
});

// ── Lo que se ha visto en una copia de la hoja de verdad ───────────────────
/** Cómo ve la oficina la celda: lo que devuelve Google sin UNFORMATTED_VALUE. */
async function comEsVeu(doc: string, a1: string): Promise<unknown> {
  const r = await sim.fetch(`https://sheets.googleapis.com/v4/spreadsheets/${doc}/values/${encodeURIComponent(a1)}`);
  return ((await r.json()) as { values?: unknown[][] }).values?.[0]?.[0];
}

await prova("mes nou: la data de les comandes que crea l'app es veu com a data, no 46363", async () => {
  await sheets.crearSeguentFull("GEN 27");
  for (const [i, nom] of ["PRIMERA", "SEGONA", "TERCERA"].entries()) {
    await sheets.crearComanda({ id: `G${i}`, customer: nom, address: "C/ Gener 1" }, "GEN 27");
  }
  for (const fila of [2, 3, 4]) {
    const vista = await comEsVeu(OFICINA, `'GEN 27'!A${fila}`);
    assert.match(String(vista), /^\d{1,2}\/\d{2}\/\d{4}$/, `la fila ${fila} enseña "${vista}"`);
  }
  senseAvisos();
});

await prova("comanda nova amb adreça del cercador: el punt va a la fulla com a número", async () => {
  // Les coordenades de Google, amb set decimals com arriben de veritat.
  const lloc = { placeId: "ChIJ-pt", address: "Carrer Major, 3", city: "08001 Barcelona", lat: 41.3850639, lng: 2.1734035 };
  await sheets.crearComanda({ id: "PT1", customer: "PUNT", address: lloc.address, city: lloc.city }, "DIC 26", lloc);
  const f = sim.valors(OFICINA, "DIC 26").find((r) => r[COL("Nº Comanda")] === "PT1")!;
  assert.equal(f[COL("_lat")], 41.3850639, `a la fulla hi ha ${f[COL("_lat")]}`);
  assert.equal(f[COL("_lng")], 2.1734035, `a la fulla hi ha ${f[COL("_lng")]}`);
  const o = (await sheets.readSheet("DIC 26")).orders.find((x) => x.codi === "PT1");
  assert.deepEqual([o?.lat, o?.lng], [41.3850639, 2.1734035]);
});

await prova("una segona part hereta el punt de la primera, com a número", async () => {
  const f = sim.valors(OFICINA, "DIC 26")[2];
  f[COL("_lat")] = 41.3850639; f[COL("_lng")] = 2.1734035;
  await sheets.crearComanda({ id: "D1", measures: "2a part", afegirPart: true }, "DIC 26");
  const parts = sim.valors(OFICINA, "DIC 26").filter((r) => r[COL("Nº Comanda")] === "D1");
  assert.equal(parts.length, 2);
  assert.deepEqual([parts[1][COL("_lat")], parts[1][COL("_lng")]], [41.3850639, 2.1734035]);
});

await prova("coordenades fetes malbé a la fulla (413850639): no es fan servir, es tornen a buscar", async () => {
  const f = sim.valors(OFICINA, "DIC 26")[2];
  f[COL("_lat")] = 413850639; f[COL("_lng")] = 21734035;
  const d1 = (await sheets.readSheet("DIC 26")).orders.find((o) => o.codi === "D1");
  assert.deepEqual([d1?.lat, d1?.lng], [null, null]);
});

// ── Lo que ha salido recorriendo la app entera (scripts/e2e) ───────────────
await prova("desfer una entrega no li treu el dia (torna a Avui, no a la bossa)", async () => {
  const hora = new Date().toISOString();
  await sheets.writeDeliveries([{ clientId: "a", orderId: "D1", status: "entregado", recordedAt: hora }], "DIC 26");
  await sheets.writeDeliveries([{ clientId: "b", orderId: "D1", status: "pendiente", recordedAt: hora, price: null }], "DIC 26");
  const d1 = (await sheets.readSheet("DIC 26")).orders.find((o) => o.codi === "D1");
  assert.equal(d1?.status, "pendiente");
  assert.equal(d1?.date, today("Europe/Madrid"), "el dia s'ha perdut: tornaria a la bossa");
  assert.equal(d1?.deliveredTime, null, "sense hora: ja no està entregada");
  senseAvisos();
});

await prova("import d'una comanda repetida a Imports: la correcció es veu", async () => {
  // Com a la fulla de veritat: la mateixa comanda dues vegades.
  sim.valors(PRIVAT, "Imports").push(["D1", 130, "DIC 26", "21/09/2026 09:26"], ["D1", 130, "DIC 26", "21/09/2026 09:26"]);
  await sheets.writeImportes([{ orderId: "D1", price: 150, sheetTab: "DIC 26" }]);
  assert.equal((await sheets.readImportes()).get("D1"), 150);
});

await prova("dos imports de la mateixa comanda nova alhora: una sola fila", async () => {
  await Promise.all([
    sheets.writeImportes([{ orderId: "D2", price: 40, sheetTab: "DIC 26" }]),
    sheets.writeImportes([{ orderId: "D2", price: 40, sheetTab: "DIC 26" }]),
  ]);
  assert.equal(sim.valors(PRIVAT, "Imports").filter((f) => f[0] === "D2").length, 1);
});

await prova("triar una adreça del cercador en una comanda que ja tenia punt: es queda el nou", async () => {
  // D1 té l'adreça vella geocodificada (amb _geo), com les de la fulla de veritat.
  const f = sim.valors(OFICINA, "DIC 26")[2];
  f[COL("_lat")] = 41.1; f[COL("_lng")] = 1.1; f[COL("_geo")] = "Carrer MARIA, 1, 08001 Barcelona"; f[COL("_precisio")] = "carrer";
  const lloc = { placeId: "ChIJ-estatut-52", address: "Carrer de l'Estatut, 52", city: "08776 Piera", lat: 41.5214, lng: 1.7489 };
  await sheets.actualitzarComanda("D1", { address: lloc.address, city: lloc.city }, "DIC 26", lloc);
  const d1 = (await sheets.readSheet("DIC 26")).orders.find((o) => o.codi === "D1");
  assert.equal(d1?.lat, 41.5214, `el punt triat s'ha perdut en llegir: lat=${d1?.lat}`);
  assert.equal(d1?.lng, 1.7489);
  assert.equal(d1?.geoLevel, "portal");
});

await prova("comanda nova amb adreça del cercador: es llegeix amb el punt exacte", async () => {
  const lloc = { placeId: "ChIJ-major-3", address: "Carrer Major, 3", city: "08755 Castellbisbal", lat: 41.4757, lng: 1.9817 };
  await sheets.crearComanda({ id: "NOU1", customer: "NOU", address: lloc.address, city: lloc.city }, "DIC 26", lloc);
  const o = (await sheets.readSheet("DIC 26")).orders.find((x) => x.codi === "NOU1");
  assert.equal(o?.lat, 41.4757, `lat=${o?.lat}`);
  assert.equal(o?.geoLevel, "portal");
  // I si després l'oficina hi canvia l'adreça a mà, el punt vell ja no val.
  const fila = sim.valors(OFICINA, "DIC 26").find((r) => r[COL("Nº Comanda")] === "NOU1")!;
  fila[COL("Adreça")] = "Carrer Diferent, 99";
  const o2 = (await sheets.readSheet("DIC 26")).orders.find((x) => x.codi === "NOU1");
  assert.equal(o2?.lat, null, "l'oficina ha canviat l'adreça i es seguiria navegant al punt vell");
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
