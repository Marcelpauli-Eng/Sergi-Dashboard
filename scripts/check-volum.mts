/**
 * Pruebas de volumen contra el Google simulado.
 *
 *   npm run check:volum
 *
 * Lo que con tres pestañas y diez comandas no se ve: crear 100 meses seguidos
 * (con un reloj que avanza), un documento con 10 años de pestañas, un mes de
 * 2.000 comandas, mover 200 de golpe, 10.000 importes, y cuántas lecturas a
 * Google hace cada sincronización —la cuota es de unas 60 por minuto para
 * toda la app, y el móvil sincroniza cada 20 segundos—.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { JWT } from "google-auth-library";
import { SimuladorSheets, type Taula } from "./simulador-sheets.mts";

// ── Un reloj que se puede mover ────────────────────────────────────────────
const DataReal = Date;
let ara = DataReal.now();
class DataFalsa extends DataReal {
  constructor(...args: ConstructorParameters<typeof Date> | []) {
    if (args.length === 0) super(ara);
    else super(...(args as ConstructorParameters<typeof Date>));
  }
  static now() {
    return ara;
  }
}
globalThis.Date = DataFalsa as DateConstructor;
const posarRellotge = (iso: string) => {
  ara = new DataReal(iso).getTime();
};

const OFICINA = "doc-oficina";
const PRIVAT = "doc-privat";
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
JWT.prototype.getAccessToken = async () => ({ token: "fals", res: null });

const sim = new SimuladorSheets();
globalThis.fetch = sim.fetch as typeof fetch;

const sheets = await import("../lib/sheets/index.ts");
const { oblidarPestanyes } = await import("../lib/sheets/api.ts");
const { oblidarBosses } = await import("../lib/sheets/bosses.ts");
const { seguentFull, esPotCrear, fullsDelSelector, parseTabMonth } = await import("../lib/sheet-tab.ts");
const { today } = await import("../lib/dates.ts");
const { buildManifest } = await import("../lib/manifest.ts");

const CAP = [
  "Data", "Client", "Adreça", "Població", "Telèfon", "Mides", "Nº Comanda",
  "Cost despesa Winka", "Prioritat", "Estat de l'entrega", "Column 13", "Data entrega",
  "Comentaris/Observacions", "Incidencia", "_lat", "_lng", "_geo", "_placeId", "_precisio",
];
const COL = (n: string) => CAP.indexOf(n);
const fila = (codi: string, client: string) => {
  const f: unknown[] = Array(CAP.length).fill("");
  f[COL("Data")] = 46350;
  f[COL("Client")] = client;
  f[COL("Adreça")] = `Carrer ${client}, 1`;
  f[COL("Població")] = "08001 Barcelona";
  f[COL("Nº Comanda")] = codi;
  f[COL("_lat")] = 41.4;
  f[COL("_lng")] = 2.1;
  f[COL("_geo")] = `Carrer ${client}, 1, 08001 Barcelona`;
  f[COL("_precisio")] = "portal";
  return f;
};
const TAULA: Taula = {
  nom: "Tabla_1",
  fila: 0,
  fi: 6,
  col: 0,
  columnes: CAP.slice(0, 13).map(() => ({ tipus: "TEXT" as const })),
  colors: { capcalera: "#5b5fc7", bandes: ["#ffffff", "#eef0fb"] },
};

function netejar() {
  sim.docs.clear();
  sim.avisos = [];
  sim.crides = [];
  oblidarPestanyes();
  oblidarBosses();
}

const fallades: string[] = [];
async function prova(nom: string, fn: () => Promise<void>) {
  netejar();
  const t0 = DataReal.now();
  try {
    await fn();
    console.log(`  ✓ ${nom} (${((DataReal.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (error) {
    fallades.push(nom);
    console.log(`  ✗ ${nom}\n      ${String(error instanceof Error ? error.message : error).split("\n").join("\n      ")}`);
  }
}
/** Lecturas (GET) y escrituras que ha hecho la app desde `desde`. */
function crides(desde = 0) {
  const c = sim.crides.slice(desde);
  return { lectures: c.filter((x) => x.metode === "GET").length, escriptures: c.filter((x) => x.metode !== "GET").length };
}

console.log("Volum contra el simulador:");

// ── 100 meses seguidos, con el reloj avanzando ─────────────────────────────
await prova("crear 100 mesos seguits des del botó (el rellotge avança)", async () => {
  sim.doc(OFICINA, [{ title: "DIC 26", files: [CAP, fila("D1", "DESEMBRE")] }]);
  sim.posarTaula(OFICINA, "DIC 26", TAULA);
  sim.doc(PRIVAT, [{ title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"]] }]);
  const noms: string[] = ["DIC 26"];
  for (let i = 0; i < 100; i++) {
    // El dia 15 del mes de l'últim full: el següent ja es pot crear.
    const darrer = parseTabMonth(noms.at(-1)!)!;
    posarRellotge(`${darrer}-15T10:00:00Z`);
    const pla = seguentFull(await sheets.listSheetTabs());
    assert.ok(pla, `no hi ha pla després de ${noms.at(-1)}`);
    assert.ok(esPotCrear(pla.nom, today("Europe/Madrid").slice(0, 7)), `el botó no ofereix ${pla.nom} el ${today("Europe/Madrid")}`);
    await sheets.crearSeguentFull(pla.nom);
    noms.push(pla.nom);
  }
  const titols = sim.pestanyes(OFICINA).map((p) => p.title);
  assert.equal(titols.length, 101);
  assert.deepEqual(titols, noms, "les pestanyes no estan en ordre de calendari");
  // Mesos seguits, sense repetir ni saltar-ne cap.
  const mesos = titols.map((t) => parseTabMonth(t));
  for (let i = 1; i < mesos.length; i++) {
    const [a, m] = mesos[i - 1]!.split("-").map(Number);
    const esperat = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
    assert.equal(mesos[i], esperat, `${titols[i - 1]} → ${titols[i]}`);
  }
  // Cada un amb els títols a la fila 1, buit, i la seva taula amb nom propi.
  for (const p of sim.pestanyes(OFICINA).slice(1)) {
    assert.deepEqual(p.files[0], CAP, `${p.title}: títols`);
    assert.equal(p.files.slice(1).flat().filter((v) => v !== "").length, 0, `${p.title}: no és buit`);
  }
  const nomsTaules = sim.pestanyes(OFICINA).flatMap((p) => p.taules.map((t) => t.nom));
  assert.equal(new Set(nomsTaules).size, nomsTaules.length, "noms de taula repetits");
  console.log(`      ${titols.slice(0, 14).join(", ")} … ${titols.slice(-3).join(", ")}`);
});

// ── 10 años de pestañas ────────────────────────────────────────────────────
const NOMS_MES = ["GEN", "FEB", "MAR", "ABR", "MAI", "JUNY", "JUL", "AGO", "SET", "OCT", "NOV", "DIC"];
function deuAnys() {
  const pestanyes = [];
  for (let a = 17; a <= 26; a++) {
    for (let m = 0; m < 12; m++) {
      pestanyes.push({ title: `${NOMS_MES[m]} ${a}`, files: [CAP, ...Array.from({ length: 60 }, (_, i) => fila(`C${a}${m}${i}`, `CLIENT ${i}`))] });
    }
  }
  return pestanyes;
}

await prova("10 anys de pestanyes (120): el selector, el botó i el mes en curs", async () => {
  posarRellotge("2026-12-07T10:00:00Z");
  sim.doc(OFICINA, deuAnys());
  sim.doc(PRIVAT, [{ title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"]] }]);
  const tabs = await sheets.listSheetTabs();
  const selector = fullsDelSelector(tabs, "2026-12");
  assert.equal(selector.length, 12);
  assert.equal(selector.at(-1), "DIC 26");
  assert.equal(selector[0], "GEN 26");
  assert.deepEqual(seguentFull(tabs), { nom: "GEN 27", de: "DIC 26" });
  const m = await buildManifest("sergi", "Sergi");
  assert.equal(m.sheetTab, "DIC 26", "llegeix el mes en curs");
});

// ── Un mes de 2.000 comandas ───────────────────────────────────────────────
await prova("un mes de 2.000 comandes: llegir, crear-ne una i que no se'n repeteixi cap", async () => {
  posarRellotge("2026-12-07T10:00:00Z");
  const files = [CAP, ...Array.from({ length: 2000 }, (_, i) => fila(`D${i}`, `CLIENT ${i}`))];
  sim.doc(OFICINA, [{ title: "DIC 26", files }]);
  sim.doc(PRIVAT, [{ title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"]] }]);
  const t0 = DataReal.now();
  const s = await sheets.readSheet("DIC 26");
  const ms = DataReal.now() - t0;
  assert.equal(s.orders.length, 2000);
  assert.ok(ms < 2000, `llegir 2.000 comandes ha trigat ${ms} ms`);
  await sheets.crearComanda({ id: "NOVA", customer: "NOVA", address: "C/ Nova 1" }, "DIC 26");
  const despres = await sheets.readSheet("DIC 26");
  assert.equal(despres.orders.length, 2001);
  assert.equal(despres.orders.find((o) => o.codi === "NOVA")?.rowNumber, 2002, "la nova, just a sota de l'última");
  await assert.rejects(() => sheets.crearComanda({ id: "D1500", customer: "X" }, "DIC 26"), /Ja hi ha/);
});

await prova("moure 200 comandes de cop entre mesos: no se'n perd ni se'n mou cap de més", async () => {
  posarRellotge("2026-12-07T10:00:00Z");
  const files = [CAP, ...Array.from({ length: 1000 }, (_, i) => fila(`D${i}`, `CLIENT ${i}`))];
  sim.doc(OFICINA, [{ title: "DIC 26", files }, { title: "GEN 27", files: [CAP] }]);
  sim.doc(PRIVAT, [{ title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"]] }]);
  // Les parells de 0 a 398: escampades pel full, no seguides.
  const ids = Array.from({ length: 200 }, (_, i) => `D${i * 2}`);
  const r = await sheets.moureComandes(ids, "GEN 27", "DIC 26");
  assert.equal(r.mogudes.length, 200);
  const dic = (await sheets.readSheet("DIC 26")).orders.map((o) => o.codi);
  const gen = (await sheets.readSheet("GEN 27")).orders.map((o) => o.codi);
  assert.equal(dic.length, 800);
  assert.equal(gen.length, 200);
  assert.deepEqual([...gen].sort(), [...ids].sort(), "a GEN 27 no hi ha exactament les mogudes");
  assert.ok(ids.every((id) => !dic.includes(id)), "alguna moguda segueix a DIC 26");
  assert.ok(Array.from({ length: 200 }, (_, i) => `D${i * 2 + 1}`).every((id) => dic.includes(id)), "s'ha esborrat alguna que no tocava");
  // I cada una amb les seves dades, no les de la del costat.
  const g = (await sheets.readSheet("GEN 27")).orders.find((o) => o.codi === "D398");
  assert.equal(g?.customer, "CLIENT 398");
});

await prova("una cua de 150 entregues d'un cop (el mòbil sense cobertura tot el dia)", async () => {
  posarRellotge("2026-12-07T18:00:00Z");
  const files = [CAP, ...Array.from({ length: 300 }, (_, i) => fila(`D${i}`, `CLIENT ${i}`))];
  sim.doc(OFICINA, [{ title: "DIC 26", files }]);
  sim.doc(PRIVAT, [{ title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"]] }]);
  const records = Array.from({ length: 150 }, (_, i) => ({
    clientId: `c${i}`,
    orderId: `D${i}`,
    status: "entregado" as const,
    price: 10 + i,
    recordedAt: new DataReal(`2026-12-07T${String(8 + Math.floor(i / 20)).padStart(2, "0")}:${String((i * 3) % 60).padStart(2, "0")}:00Z`).toISOString(),
  }));
  const r = await sheets.writeDeliveries(records, "DIC 26");
  assert.equal(r.applied.length, 150);
  const s = await sheets.readSheet("DIC 26");
  assert.equal(s.orders.filter((o) => o.status === "entregado").length, 150);
  const imports = await sheets.readImportes();
  assert.equal(imports.get("D149"), 159);
  assert.equal(sim.valors(PRIVAT, "Imports").length, 151, "files d'import repetides");
});

// ── 10.000 importes ────────────────────────────────────────────────────────
await prova("10.000 imports guardats: actualitzar-ne 50 i afegir-ne 50", async () => {
  const imports = [["Comanda", "Import", "Full", "Actualitzat"], ...Array.from({ length: 10000 }, (_, i) => [`X${i}`, i, "NOV 26", ""])];
  sim.doc(PRIVAT, [{ title: "Imports", files: imports }]);
  sim.doc(OFICINA, [{ title: "DIC 26", files: [CAP] }]);
  const entrades = [
    ...Array.from({ length: 50 }, (_, i) => ({ orderId: `X${i * 100}`, price: 1, sheetTab: "DIC 26" })),
    ...Array.from({ length: 50 }, (_, i) => ({ orderId: `N${i}`, price: 2, sheetTab: "DIC 26" })),
  ];
  await sheets.writeImportes(entrades);
  const llegits = await sheets.readImportes();
  assert.equal(llegits.size, 10050);
  assert.equal(llegits.get("X4900"), 1, "una de les actualitzades");
  assert.equal(llegits.get("X9900"), 9900, "una que no s'havia de tocar");
  assert.equal(llegits.get("N49"), 2);
  assert.equal(sim.valors(PRIVAT, "Imports").length, 10051);
});

// ── Cuántas lecturas por sincronización ────────────────────────────────────
function ambBosses(n: number) {
  posarRellotge("2026-12-07T10:00:00Z");
  sim.doc(OFICINA, deuAnys());
  const clients = [["Codi", "Nom", "NIF", "Adreça", "CP", "Població", "Província", "Full"], ["34", "WINKAPLAST SL", "B1", "", "", "", "", ""]];
  for (let i = 0; i < n; i++) {
    const doc = `${String(i).padStart(3, "0")}cli${"abcdefghijklmnopqrstuvwxyz"[i]}-full`;
    clients.push([String(100 + i), `CLIENT ${i} SL`, `B${i}`, "", "", "", "", doc]);
    sim.doc(doc, [{ title: "DIC 26", files: [CAP, fila(`K${i}`, `CLIENT ${i}`)] }]);
  }
  sim.doc(PRIVAT, [{ title: "Clients", files: clients }, { title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"]] }]);
}

for (const n of [3, 10, 20]) {
  await prova(`lectures per sincronització amb ${n} bosses de clients`, async () => {
    ambBosses(n);
    const c0 = sim.crides.length;
    await buildManifest("sergi", "Sergi");
    const primera = crides(c0);
    const c1 = sim.crides.length;
    await buildManifest("sergi", "Sergi");
    const segona = crides(c1);
    // Cada 20 s amb l'app davant: 3 per minut i per mòbil.
    const perMinut = segona.lectures * 3;
    console.log(`      1a: ${primera.lectures} lectures · següents: ${segona.lectures} → ${perMinut}/min amb un mòbil, ${perMinut * 2}/min amb dos (quota ~60)`);
    if (n === 3) assert.ok(perMinut <= 30, `amb 3 bosses ja són ${perMinut} lectures/min per mòbil`);
  });
}

console.log(
  fallades.length === 0
    ? "✓ scripts/check-volum.mts — volum contra el simulador"
    : `\n✗ ${fallades.length} fallades:\n  - ${fallades.join("\n  - ")}`,
);
if (fallades.length > 0) process.exit(1);
