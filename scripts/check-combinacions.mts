/**
 * Combinaciones de todo lo que hace la app, con varias bosses de clientes y
 * los datos raros que salen en las hojas de verdad.
 *
 *   npm run check:combinacions
 *
 * Cuatro documentos de comandas —el de siempre, el segundo del entorno
 * (Bricomuebles) y dos clientes con hoja propia (Green PVC, Saint Gobain)—
 * más el privado. Las filas tienen la forma de las de verdad (copiadas a
 * mano de una copia de las hojas, con datos inventados): números de comanda
 * como "C260800902W", "1.308.008.899" (un número), "SANT CELONI"; teléfonos
 * como "Marti Pozo: +34 640 66 25 83" o 972476773 (un número); la hora de
 * la entrega dentro de "Data entrega"; el coste con €.
 *
 * Lo que se mira siempre: que lo que entra sale igual. Crear, mover unas o
 * todas, deshacer, borrar y deshacer, cambiar el número, facturar… y la
 * hoja tiene que quedar como estaba, celda a celda, con lo que es y con
 * cómo se ve. Y Google no tiene que marcar nada (desplegables, fechas, filas
 * fuera de la tabla).
 *
 * Al final, una secuencia al azar (con semilla fija, siempre la misma) de
 * 200 operaciones sobre las cuatro bosses, comprobando después de cada una.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { JWT } from "google-auth-library";
import { SimuladorSheets, serial, type Taula } from "./simulador-sheets.mts";

const OFICINA = "doc-oficina";
const SEGON = "doc-bricomuebles";
const PRIVAT = "doc-privat";
const GREEN = "doc-greenpvc";
const SAINT = "doc-saintgobain";
const NOU = "doc-nouclient";
const API = "https://sheets.googleapis.com/v4/spreadsheets/";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
Object.assign(process.env, {
  GOOGLE_SERVICE_ACCOUNT_EMAIL: "proves@exemple.iam.gserviceaccount.com",
  GOOGLE_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  GOOGLE_SHEET_ID: OFICINA,
  GOOGLE_SHEET_ID_2: SEGON,
  GOOGLE_SHEET_NOM_2: "Bricomuebles",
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
type Origen = Awaited<ReturnType<typeof sheets.origens>>[number];

// ── Las hojas ──────────────────────────────────────────────────────────────
const CAP = [
  "Data", "Client", "Adreça", "Població", "Telèfon", "Mides", "Nº Comanda",
  "Cost despesa Winka", "Prioritat", "Estat de l'entrega", "Column 13", "Data entrega",
  "Comentaris/Observacions", "Incidencia", "_lat", "_lng", "_geo", "_placeId", "_precisio",
];
const COL = (nom: string) => CAP.indexOf(nom);
const ESTATS = ["Pendent", "Incidencia", "Entregat", "En curs"];
const PRIORITATS = ["Urgent", "Normal", "P2", "P3"];
const COLS_TAULA = COL("Comentaris/Observacions") + 1;

/** Una fila tal y como queda guardada después de que la oficina la teclee. */
interface Dades {
  codi: unknown;
  client?: string;
  adreca?: string;
  poble?: string;
  telefon?: unknown;
  mides?: string;
  dia?: number;
  entrega?: number;
  estat?: string;
  cost?: number;
  lat?: number;
  lng?: number;
}
const DIA = serial(2026, 12, 4);
function fila(d: Dades): unknown[] {
  const f: unknown[] = Array(CAP.length).fill("");
  f[COL("Data")] = d.dia ?? DIA;
  f[COL("Client")] = d.client ?? "";
  f[COL("Adreça")] = d.adreca ?? "";
  f[COL("Població")] = d.poble ?? "";
  f[COL("Telèfon")] = d.telefon ?? "";
  f[COL("Mides")] = d.mides ?? "";
  f[COL("Nº Comanda")] = d.codi;
  f[COL("Cost despesa Winka")] = d.cost ?? "";
  f[COL("Estat de l'entrega")] = d.estat ?? "";
  f[COL("Data entrega")] = d.entrega ?? "";
  if (d.lat !== undefined) {
    f[COL("_lat")] = d.lat;
    f[COL("_lng")] = d.lng;
    f[COL("_geo")] = `${d.adreca}, ${d.poble}`;
    f[COL("_precisio")] = "carrer";
  }
  return f;
}

/** Las comandas de cada documento, con la forma de las de verdad. */
const COMANDES: Record<string, Dades[]> = {
  [OFICINA]: [
    { codi: "C260900733", client: "MIRIAM ARBORES", mides: "220 x 80 x 143 cm", telefon: "610 94 34 62", estat: "Entregat", entrega: serial(2026, 12, 2) },
    { codi: "C260900733", client: "MIRIAM ARBORES", mides: "200 x 80 x 100 cm" },
    { codi: "C260800902W", client: "OBRES MARTI", telefon: "Marti Pozo: +34 640 66 25 83", mides: "3 palets + 1 marco ", cost: 268.53 },
    { codi: "C261001474/1480", client: "FRANCISCO SANCHEZ", adreca: "CAN MASSUET DEL FAR. CARRER / AVENIDA DOSRIUS, 29", poble: "08319 DOSRIUS", telefon: "630 04 34 33", lat: 41.6186999, lng: 2.42384 },
    { codi: "INCHAUSTI", client: "GREEN PVC 2010 SL", telefon: 972476773, mides: "1 vidrio" },
  ],
  [SEGON]: [
    { codi: 1308008899, client: "GRANADOS", poble: "Piera", estat: "Entregat", entrega: serial(2026, 12, 3, 10, 58), lat: 41.518091, lng: 1.7441475 },
    { codi: "1308-008525", client: "BOTIGA", poble: "Martorell" },
    { codi: 1308008928, client: "CLIENT 3", poble: "Abrera" },
  ],
  [GREEN]: [
    { codi: "SANT CELONI", estat: "Entregat", entrega: serial(2026, 12, 1, 23, 20) },
    { codi: "GRANOLLERS ( PORTA )", estat: "Entregat", entrega: serial(2026, 12, 1, 23, 19) },
    { codi: "MATARO" },
  ],
  [SAINT]: [
    { codi: 850015352, client: "BOTIGA SANTA CRISTINA", estat: "Entregat", entrega: serial(2026, 12, 2, 9, 44) },
    { codi: 850014900, client: "G7H9" },
  ],
};

/** El formato de cada columna en las filas de comandas, como en las de verdad. */
function formatar(doc: string, tab: string, files: [number, number]) {
  sim.posarFormat(doc, tab, files, [COL("Data"), COL("Data") + 1], { numero: "DATA" });
  // Bricomuebles enseña la hora de la entrega; el resto, solo el día.
  sim.posarFormat(doc, tab, files, [COL("Data entrega"), COL("Data entrega") + 1], { numero: doc === SEGON ? "DATA_HORA" : "DATA" });
  sim.posarFormat(doc, tab, files, [COL("Cost despesa Winka"), COL("Cost despesa Winka") + 1], { numero: "EUR" });
  if (doc === SEGON) sim.posarFormat(doc, tab, files, [COL("Nº Comanda"), COL("Nº Comanda") + 1], { numero: "MILERS" });
}

const taula = (fi: number): Taula => ({
  nom: "Tabla_1",
  fila: 0,
  fi,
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
  colors: { capcalera: "#5360c1", bandes: ["#ffffff", "#f6f8f9"] },
});

/**
 * Un documento de comandas: OCT y NOV normales, DIC como tabla (títulos en
 * la 1, como el de verdad) con cuatro filas vacías preparadas al final.
 */
function document(doc: string) {
  const files = COMANDES[doc].map(fila);
  const cap = doc === SEGON ? [...CAP, "", "RESUM D'ENTREGUES"] : CAP;
  sim.doc(doc, [
    { title: "OCT 26", files: [cap, fila({ codi: "OCT-1", client: "OCTUBRE", dia: serial(2026, 10, 5) })] },
    { title: "NOV 26", files: [cap, fila({ codi: "NOV-1", client: "NOVEMBRE", dia: serial(2026, 11, 5) })] },
    { title: "DIC 26", files: [cap, ...files] },
  ]);
  for (const tab of ["OCT 26", "NOV 26"]) formatar(doc, tab, [1, 40]);
  const fi = files.length + 1 + 4;
  sim.posarTaula(doc, "DIC 26", taula(fi));
  formatar(doc, "DIC 26", [1, fi]);
}

function muntar() {
  sim.docs.clear();
  sim.avisos = [];
  sim.crides = [];
  oblidarPestanyes();
  oblidarBosses();
  for (const doc of [OFICINA, SEGON, GREEN, SAINT]) document(doc);
  sim.doc(PRIVAT, [
    {
      title: "Clients",
      files: [
        ["Codi", "Nom", "NIF", "Adreça", "CP", "Població", "Província", "Full"],
        ["BRI", "Bricomuebles", "B1", "C/ X", "08000", "Bcn", "Bcn", SEGON],
        ["GRE", "Green PVC", "B2", "Av. Mas Vila 92", "17457", "Riudellots", "Girona", GREEN],
        ["SGO", "Saint Gobain", "B3", "C/ Y", "08000", "Bcn", "Bcn", SAINT],
        ["007", "Client sense full", "B4", "C/ Z", "08000", "Bcn", "Bcn", ""],
      ],
    },
    { title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"]] },
  ]);
}

// ── Utilidades ─────────────────────────────────────────────────────────────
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
function senseAvisos() {
  assert.deepEqual(sim.avisos, [], JSON.stringify(sim.avisos, null, 1));
}
async function falla(fn: () => Promise<unknown>, conte: RegExp) {
  await assert.rejects(fn, (e: Error) => {
    assert.match(e.message, conte);
    return true;
  });
}

/** Cómo lo ve la oficina: la pestaña entera leída con formato. */
async function vista(doc: string, tab: string): Promise<unknown[][]> {
  const r = await sim.fetch(`${API}${doc}/values/${encodeURIComponent(`'${tab}'!A1:ZZ`)}`);
  return ((await r.json()) as { values?: unknown[][] }).values ?? [];
}

/**
 * Las comandas de una pestaña tal y como están: cada celda con lo que es y
 * cómo se ve, por el título de su columna. Sin orden (mover las pone al
 * final) y sin las filas vacías.
 */
async function foto(doc: string, tab: string, comEsVeuLaData = true): Promise<string[]> {
  const cru = sim.valors(doc, tab);
  const vist = await vista(doc, tab);
  const cap = cru[0] ?? [];
  const files: string[] = [];
  for (let i = 1; i < cru.length; i++) {
    const f = cru[i] ?? [];
    if (!f.some((v) => v !== "" && v !== null && v !== undefined)) continue;
    const cel: Record<string, unknown> = {};
    f.forEach((v, j) => {
      if (v === "" || v === null || v === undefined) return;
      const nom = String(cap[j] || j);
      // La hora de la entrega se conserva siempre; si se ve o no depende del
      // formato de la fila donde cae (un mes nuevo no tiene ninguno).
      cel[nom] = comEsVeuLaData || !nom.startsWith("Data") ? [v, vist[i]?.[j]] : [v];
    });
    files.push(JSON.stringify(cel));
  }
  return files.sort();
}

async function fotos(comEsVeuLaData = true): Promise<Record<string, string[]>> {
  const r: Record<string, string[]> = {};
  for (const doc of [OFICINA, SEGON, GREEN, SAINT]) {
    for (const p of sim.pestanyes(doc)) r[`${doc}/${p.title}`] = await foto(doc, p.title, comEsVeuLaData);
  }
  return r;
}

/** El mes siguiente en el documento de siempre: lo crea el botón del menú. */
async function gener() {
  await sheets.crearSeguentFull("GEN 27");
}

/** Que cada fila de comandas esté dentro de la tabla, si la pestaña tiene. */
function dinsLaTaula(doc: string, tab: string) {
  const [t] = sim.taules(doc, tab);
  if (!t) return;
  const files = sim.valors(doc, tab);
  for (let i = 1; i < files.length; i++) {
    if ((files[i] ?? []).some((v) => v !== "" && v !== undefined && v !== null)) {
      assert.ok(i < t.fi, `${doc}/${tab}: la fila ${i + 1} és fora de la taula (acaba a la ${t.fi})`);
    }
  }
  assert.ok(t.fi > 1, `${doc}/${tab}: la taula s'ha quedat sense cap fila`);
}

/** La oficina teclea filas a mano debajo de la última con algo. */
async function teclejar(doc: string, tab: string, files: unknown[][]) {
  const valors = sim.valors(doc, tab);
  let n = valors.length;
  while (n > 1 && !(valors[n - 1] ?? []).some((v) => v !== "" && v !== undefined)) n--;
  await sim.fetch(`${API}${doc}/values/${encodeURIComponent(`'${tab}'!A${n + 1}`)}?valueInputOption=USER_ENTERED`, {
    method: "PUT",
    body: JSON.stringify({ values: files }),
  });
}

let ORIGENS: Origen[] = [];
async function origens() {
  ORIGENS = await sheets.origens();
  return ORIGENS;
}
const DOC_DE = (o: Origen) => o.sheetId;

/** Lo que la app ve de una comanda: lo que se teclea y lo que se escribe. */
const resum = (o: { id: string; codi: string; customer: string; address: string; city: string | null; phone: string | null; measures: string | null; notes: string | null; status: string }) =>
  ({ id: o.id, codi: o.codi, customer: o.customer, address: o.address, city: o.city, phone: o.phone, measures: o.measures, notes: o.notes, status: o.status });

// Los textos raros que se pueden teclear en el móvil. Todos vistos o
// probados en Google de verdad: sin apóstrofo, cada uno se convierte en
// otra cosa (ver la cabecera de simulador-sheets.mts).
const RAROS = [
  "00123", "0034690141713", "1308.008899", "1.308.008.928", "12,5", "1e5", "(1)", "-5",
  "1/2", "1-2", "1.5", "2026-12-09", "1:30", "50%", "3€", "TRUE", "#N/A", "=1+1", "=)",
  "+34 600 000 000", "+34690141713", "12345678901234567890", "C1, C2", "A;B", "@x",
  "'doble", "ñandú àèí", "C260500748W (2/4)", "1/2 palet",
];

/** Los que valen de número de comanda: sin ":" ni "#" (ver `validarCodi`). */
const CODIS = RAROS.filter((x) => !/[:#]/.test(x));

console.log("Combinacions contra el simulador:");

// ── Crear con textos raros en todas las bosses ─────────────────────────────
await prova("codis i textos raros creats des del mòbil: es llegeixen igual a les 4 bosses", async () => {
  for (const origen of await origens()) {
    for (const [i, raro] of CODIS.entries()) {
      await sheets.crearComanda(
        { id: raro, customer: raro, address: `C/ ${raro}`, city: raro, phone: raro, measures: raro, notes: raro },
        "DIC 26",
        null,
        origen,
      );
      if (i % 10 === 0) await sheets.crearComanda({ id: `${raro}`, afegirPart: true, phone: "+34 640 66 25 83" }, "DIC 26", null, origen);
    }
    const s = await sheets.readSheet("DIC 26", origen);
    for (const raro of CODIS) {
      const o = s.orders.find((x) => x.codi === raro);
      assert.ok(o, `${origen.nom}: la comanda "${raro}" no surt (hi ha: ${s.orders.map((x) => x.codi).slice(-6).join(" | ")})`);
      assert.deepEqual(
        [o.customer, o.address, o.city, o.phone, o.measures, o.notes],
        [raro, `C/ ${raro}`, raro, raro, raro, raro],
        `${origen.nom}: "${raro}" no torna igual`,
      );
      assert.equal(o.id, origen.id ? `${origen.id}:${raro}` : raro);
    }
    // El mismo número otra vez: se detecta, aunque sea raro.
    await falla(() => sheets.crearComanda({ id: "00123" }, "DIC 26", null, origen), /Ja hi ha/);
    await falla(() => sheets.crearComanda({ id: "+34 600 000 000" }, "DIC 26", null, origen), /Ja hi ha/);
    dinsLaTaula(DOC_DE(origen), "DIC 26");
  }
  senseAvisos();
});

await prova("l'import d'una comanda amb número raro va i torna per la seva clau", async () => {
  for (const origen of await origens()) {
    await sheets.crearComanda({ id: "1308.008899" }, "DIC 26", null, origen);
    const o = (await sheets.readSheet("DIC 26", origen)).orders.find((x) => x.codi === "1308.008899")!;
    await sheets.writeImportes([{ orderId: o.id, price: 12.5, sheetTab: "DIC 26" }]);
    assert.equal((await sheets.readImportes()).get(o.id), 12.5, `${origen.nom}: l'import s'ha perdut`);
  }
});

await prova("un número amb \":\" o \"#\" no es pot crear ni posar (es confondria amb una altra bossa o part)", async () => {
  await falla(() => sheets.crearComanda({ id: "2:15" }, "DIC 26"), /":"/);
  await falla(() => sheets.crearComanda({ id: "748#2" }, "DIC 26"), /"#"/);
  await falla(() => sheets.actualitzarComanda("INCHAUSTI", {}, "DIC 26", null, "2:15"), /":"/);
});

// ── Editar ─────────────────────────────────────────────────────────────────
await prova("corregir camps amb textos raros: es guarden tal qual", async () => {
  for (const origen of await origens()) {
    const s = await sheets.readSheet("DIC 26", origen);
    const o = s.orders[s.orders.length - 1];
    const dades = { customer: "(1) CLIENT", phone: "+34 600 00 00 00", measures: "1/2 palet", notes: "=trucar abans", address: "C/ Major 1-2", city: "08001" };
    assert.equal(await sheets.actualitzarComanda(o.id, dades, "DIC 26"), true);
    const d = (await sheets.readSheet("DIC 26", origen)).orders.find((x) => x.id === o.id)!;
    assert.deepEqual(
      [d.customer, d.phone, d.measures, d.notes, d.address, d.city],
      [dades.customer, dades.phone, dades.measures, dades.notes, dades.address, dades.city],
      origen.nom,
    );
  }
  senseAvisos();
});

await prova("canviar el número a un de raro i tornar-hi: l'import el segueix", async () => {
  for (const origen of await origens()) {
    const s = await sheets.readSheet("DIC 26", origen);
    const o = s.orders.find((x) => x.parts === 1)!;
    await sheets.writeImportes([{ orderId: o.id, price: 33, sheetTab: "DIC 26" }]);
    for (const nou of ["00123", "+34 1", o.codi]) {
      const ara = (await sheets.readSheet("DIC 26", origen)).orders.find((x) => x.rowNumber === o.rowNumber)!;
      await sheets.actualitzarComanda(ara.id, {}, "DIC 26", null, nou);
      const despres = (await sheets.readSheet("DIC 26", origen)).orders.find((x) => x.rowNumber === o.rowNumber)!;
      assert.equal(despres.codi, nou, `${origen.nom}: el número ha quedat "${despres.codi}"`);
      assert.equal((await sheets.readImportes()).get(despres.id), 33, `${origen.nom}: l'import no ha seguit "${nou}"`);
    }
  }
  senseAvisos();
});

// ── Mover ─────────────────────────────────────────────────────────────────
await prova("moure només unes comandes d'un client a un altre mes: la resta, intacta", async () => {
  const [, , green] = await origens();
  const abans = await fotos(false);
  const s = await sheets.readSheet("DIC 26", green);
  const ids = s.orders.slice(0, 2).map((o) => o.id);
  await sheets.moureComandes(ids, "GEN 27", "DIC 26");
  const despres = await fotos(false);
  // Las otras bosses, ni tocadas.
  for (const clau of Object.keys(abans)) {
    if (!clau.startsWith(GREEN)) assert.deepEqual(despres[clau], abans[clau], `${clau} ha canviat`);
  }
  // Las movidas, iguales celda a celda; la que se ha quedado, también.
  const mogudes = despres[`${GREEN}/GEN 27`];
  const quedades = despres[`${GREEN}/DIC 26`];
  assert.deepEqual([...mogudes, ...quedades].sort(), abans[`${GREEN}/DIC 26`], "les mogudes no són iguals");
  assert.equal(mogudes.length, 2);
  dinsLaTaula(GREEN, "DIC 26");
  senseAvisos();
});

await prova("moure TOTES les comandes de TOTES les bosses a GEN 27 i desfer-ho: tot queda igual", async () => {
  await gener();
  const abans = await fotos();
  const mogudes: { origen: Origen; ids: string[] }[] = [];
  for (const origen of await origens()) {
    const s = await sheets.readSheet("DIC 26", origen);
    const ids = s.orders.map((o) => o.id);
    const r = await sheets.moureComandes(ids, "GEN 27", "DIC 26");
    assert.equal(r.mogudes.length, ids.length, origen.nom);
    assert.equal((await sheets.readSheet("DIC 26", origen)).orders.length, 0, `${origen.nom}: en queden a DIC 26`);
    // La tabla no se queda en solo los títulos: lo siguiente cae dentro.
    const [t] = sim.taules(DOC_DE(origen), "DIC 26");
    assert.ok(t.fi > 1, `${origen.nom}: la taula de DIC 26 s'ha quedat sense files`);
    mogudes.push({ origen, ids });
  }
  // Deshacer: cada bossa vuelve a su DIC 26.
  for (const { origen, ids } of mogudes) {
    await sheets.moureComandes(ids, "DIC 26", "GEN 27");
    dinsLaTaula(DOC_DE(origen), "DIC 26");
  }
  const despres = await fotos();
  for (const [clau, files] of Object.entries(abans)) {
    assert.deepEqual(despres[clau], files, `${clau} no ha quedat igual`);
  }
  for (const origen of ORIGENS) {
    assert.deepEqual(despres[`${DOC_DE(origen)}/GEN 27`], [], `${origen.nom}: GEN 27 no ha quedat buit`);
  }
  senseAvisos();
});

await prova("buidar DIC 26 movent-ho tot i crear-hi una comanda nova: cau dins la taula", async () => {
  await gener();
  for (const origen of await origens()) {
    const ids = (await sheets.readSheet("DIC 26", origen)).orders.map((o) => o.id);
    await sheets.moureComandes(ids, "GEN 27", "DIC 26");
    await sheets.crearComanda({ id: "NOVA", customer: "+34 1" }, "DIC 26", null, origen);
    dinsLaTaula(DOC_DE(origen), "DIC 26");
    const s = await sheets.readSheet("DIC 26", origen);
    assert.deepEqual(s.orders.map((o) => [o.codi, o.customer]), [["NOVA", "+34 1"]]);
  }
  senseAvisos();
});

await prova("moure'n més de les que caben a un mes nou buit: totes dins la taula i la data com a data", async () => {
  // GEN 27 es copia de DIC 26 amb les seves files (9) buides; després
  // DIC 26 creix i se n'hi mouen 11.
  await gener();
  for (let i = 0; i < 6; i++) await sheets.crearComanda({ id: `MES-${i}`, customer: "+34 6" }, "DIC 26");
  const ids = (await sheets.readSheet("DIC 26")).orders.map((o) => o.id);
  assert.ok(ids.length > sim.taules(OFICINA, "GEN 27")[0].fi - 1, "la prova no omple la taula");
  await sheets.moureComandes(ids, "GEN 27", "DIC 26");
  dinsLaTaula(OFICINA, "GEN 27");
  const vist = await vista(OFICINA, "GEN 27");
  for (let i = 1; i <= ids.length; i++) {
    assert.match(String(vist[i]?.[COL("Data")]), /^\d{1,2}\/\d{2}\/\d{4}$/, `la fila ${i + 1} ensenya "${vist[i]?.[COL("Data")]}"`);
  }
  assert.equal((await sheets.readSheet("GEN 27")).orders.length, ids.length);
  senseAvisos();
});

await prova("les files de l'oficina en un mes passat (OCT 26) es mouen i tornen igual", async () => {
  // Tecleado como lo hace la oficina: Google convierte lo que convierte.
  for (const doc of [OFICINA, SEGON, GREEN, SAINT]) {
    await teclejar(doc, "OCT 26", [
      ["4/10/2026", "OFICINA 1", "", "Piera", "+34 640 66 25 83", "1,5", "1308.008899", "", "", "Entregat", "", "5/10/2026 9:30"],
      ["4/10/2026", "OFICINA 2", "C/ 1", "", "00123", "1/2 palet", "00456", "268,53€", "Urgent"],
      ["5/10/2026", "OFICINA 3", "", "", "972476773", "", "C1, C2", "", "", "", "", "6/10/2026"],
    ]);
  }
  const abans = await fotos();
  for (const origen of await origens()) {
    const s = await sheets.readSheet("OCT 26", origen);
    // Lo que la app lee de lo que tecleó la oficina.
    const codis = s.orders.map((o) => o.codi);
    assert.deepEqual(codis, ["OCT-1", "1308008899", "456", "C1, C2"], `${origen.nom}: ${codis.join(" | ")}`);
    assert.equal(s.orders[1].phone, "#ERROR!", "la oficina ve #ERROR! al teléfono con +34: la app igual");
    assert.equal(s.orders[1].deliveredTime, "09:30");
    await sheets.moureComandes(s.orders.map((o) => o.id), "NOV 26", "OCT 26");
    const nov = await sheets.readSheet("NOV 26", origen);
    assert.deepEqual(nov.orders.map((o) => o.codi).slice(1), codis, `${origen.nom}: no han arribat iguals`);
    assert.equal(nov.orders.find((o) => o.codi === "1308008899")?.deliveredTime, "09:30", "l'hora s'ha perdut");
    await sheets.moureComandes(s.orders.map((o) => o.id), "OCT 26", "NOV 26");
  }
  const despres = await fotos();
  for (const [clau, files] of Object.entries(abans)) assert.deepEqual(despres[clau], files, `${clau} no ha quedat igual`);
});

// ── Borrar y deshacer ──────────────────────────────────────────────────────
await prova("esborrar i desfer cada comanda de cada bossa: tot queda igual", async () => {
  const abans = await fotos();
  for (const origen of await origens()) {
    for (const o of (await sheets.readSheet("DIC 26", origen)).orders) {
      const esborrada = await sheets.esborrarComanda(o.id, "DIC 26");
      assert.ok(esborrada, `${origen.nom}: ${o.id} no s'ha esborrat`);
      // El Desfer passa pel mòbil: la fila va i torna en JSON.
      const viatge = JSON.parse(JSON.stringify(esborrada));
      await sheets.restaurarComanda(o.id, viatge.full, viatge.fila);
    }
    dinsLaTaula(DOC_DE(origen), "DIC 26");
  }
  const despres = await fotos();
  for (const [clau, files] of Object.entries(abans)) assert.deepEqual(despres[clau], files, `${clau} no ha quedat igual`);
  senseAvisos();
});

await prova("esborrar totes les comandes d'un mes una a una: la taula no es queda sense files", async () => {
  for (const origen of await origens()) {
    for (const o of (await sheets.readSheet("DIC 26", origen)).orders.reverse()) {
      await sheets.esborrarComanda(o.id, "DIC 26");
    }
    assert.equal((await sheets.readSheet("DIC 26", origen)).orders.length, 0);
    await sheets.crearComanda({ id: "DESPRES" }, "DIC 26", null, origen);
    dinsLaTaula(DOC_DE(origen), "DIC 26");
  }
  senseAvisos();
});

// ── Entregas ───────────────────────────────────────────────────────────────
await prova("entregar, incidència i desfer a totes les bosses: estat del desplegable i el dia es queda", async () => {
  const ara = new Date().toISOString();
  for (const origen of await origens()) {
    for (const codi of ["E-1", "E-2"]) await sheets.crearComanda({ id: codi }, "DIC 26", null, origen);
    const s = await sheets.readSheet("DIC 26", origen);
    const [a, b] = s.orders.filter((o) => o.status === "pendiente");
    await sheets.writeDeliveries([
      { clientId: "x", orderId: a.id, status: "entregado", recordedAt: ara, price: 10 },
      { clientId: "x", orderId: b.id, status: "incidencia", recordedAt: ara, note: "+34 no contesta" },
    ], "DIC 26");
    const d = await sheets.readSheet("DIC 26", origen);
    assert.equal(d.orders.find((o) => o.id === a.id)?.status, "entregado", origen.nom);
    assert.equal(d.orders.find((o) => o.id === b.id)?.status, "incidencia", origen.nom);
    await sheets.writeDeliveries([{ clientId: "x", orderId: a.id, status: "pendiente", recordedAt: ara, price: null }], "DIC 26");
    assert.equal((await sheets.readSheet("DIC 26", origen)).orders.find((o) => o.id === a.id)?.status, "pendiente");
  }
  senseAvisos();
});

// ── Clientes ───────────────────────────────────────────────────────────────
await prova("clients: afegir-ne un amb codi 007 i full propi, fer-hi comandes, i treure'l", async () => {
  sim.doc(NOU, [{ title: "DIC 26", files: [CAP] }]);
  const clients = await sheets.readClients();
  assert.deepEqual(clients.map((c) => c.codigo), ["BRI", "GRE", "SGO", "007"], "el codi 007 s'ha llegit malament");
  const nou = { codigo: "0042", nombre: "Client Nou, SL", nif: "B00000000", direccion: "C/ +34", cp: "08001", poblacion: "Bcn", provincia: "Bcn" };
  await sheets.writeClients([...clients, nou]);
  // La oficina pega la URL de su hoja en la columna H.
  sim.valors(PRIVAT, "Clients")[5][7] = NOU;
  oblidarBosses();
  const amb = await origens();
  const bossa = amb.find((o) => o.sheetId === NOU);
  assert.ok(bossa, "la bossa del client nou no surt");
  assert.equal(bossa.client, "0042");
  await sheets.crearComanda({ id: "00123", phone: "+34 600" }, "DIC 26", null, bossa);
  const s = await sheets.readSheet("DIC 26", bossa);
  assert.equal(s.orders[0].id, `${bossa.id}:00123`);
  assert.equal(s.orders[0].billingClient, "0042");
  // Guardar los clientes otra vez no le quita la hoja a nadie.
  await sheets.writeClients(await sheets.readClients());
  oblidarBosses();
  assert.deepEqual((await origens()).map((o) => o.sheetId), [OFICINA, SEGON, GREEN, SAINT, NOU]);
  assert.deepEqual((await sheets.readClients()).map((c) => c.codigo), ["BRI", "GRE", "SGO", "007", "0042"]);
  // Quitarlo: su bossa desaparece y las otras siguen con su hoja.
  await sheets.writeClients((await sheets.readClients()).filter((c) => c.codigo !== "0042"));
  oblidarBosses();
  assert.deepEqual((await origens()).map((o) => o.sheetId), [OFICINA, SEGON, GREEN, SAINT]);
  assert.deepEqual(
    (sim.valors(PRIVAT, "Clients")[5] ?? []).filter((v) => v !== ""),
    [],
    "la fila del client tret s'ha quedat",
  );
  // Su hoja no se toca.
  assert.equal(sim.valors(NOU, "DIC 26").length, 2);
});

// ── Facturas ───────────────────────────────────────────────────────────────
await prova("factura amb números raros de diverses bosses: es torna a llegir igual i no es pot repetir", async () => {
  const lineas = [
    { comanda: "1308008899", importe: 10, grup: "Bricomuebles", id: "2:1308008899" },
    { comanda: "C1, C2", importe: 20.5, grup: "Winkaplast", id: "C1, C2" },
    { comanda: "00123", importe: 30, grup: "Green PVC", id: "doc-greenp:00123" },
    { comanda: "=1+1", importe: 1, grup: "Green PVC", id: "doc-greenp:=1+1" },
    { comanda: "C260900733 (1/2)", importe: 1000, grup: "Winkaplast", id: "C260900733" },
  ];
  const base = lineas.reduce((s, l) => s + l.importe, 0);
  await sheets.emitirFactura({ fecha: "2026-12-08", periodo: "DIC 26", lineas, base, iva: 0, irpf: 0, total: base, client: "007", primerNumero: 1 }, "Winkaplast");
  const [f] = await sheets.readFacturas();
  assert.deepEqual(f.lineas, lineas, "les línies no tornen iguals");
  assert.equal(f.client, "007");
  await falla(
    () => sheets.emitirFactura({ fecha: "2026-12-08", periodo: "DIC 26", lineas: [lineas[1]], base: 1, iva: 0, irpf: 0, total: 1, primerNumero: 1 }, "Winkaplast"),
    /ja està/,
  );
  // Una factura de una sola comanda con número que parece un número.
  await sheets.emitirFactura({ fecha: "2026-12-08", periodo: "DIC 26", lineas: [{ comanda: "00777", importe: 5, id: "00777" }], base: 5, iva: 0, irpf: 0, total: 5, primerNumero: 1 }, "Winkaplast");
  const [g] = await sheets.readFacturas();
  assert.equal(g.lineas[0].comanda, "00777");
});

// ── Al azar ────────────────────────────────────────────────────────────────
/** Un generador con semilla: la misma secuencia cada vez. */
function atzar(llavor: number) {
  let s = llavor >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

await prova("200 operacions a l'atzar sobre les 4 bosses: res es perd, res es duplica, res canvia", async () => {
  const r = atzar(20261208);
  const tria = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const MESOS = ["NOV 26", "DIC 26", "GEN 27"];
  await gener();
  await origens();
  /** Lo que tiene que haber: por bossa y mes, cada comanda con sus datos. */
  const model = new Map<string, Map<string, string>>();
  const clau = (o: Origen, mes: string) => `${o.id}|${mes}`;
  const llegir = async (o: Origen, mes: string) => {
    try {
      return (await sheets.readSheet(mes, o)).orders;
    } catch {
      return [];
    }
  };
  for (const o of ORIGENS) {
    for (const mes of MESOS) {
      model.set(clau(o, mes), new Map((await llegir(o, mes)).map((x) => [x.id, JSON.stringify(resum(x))])));
    }
  }
  let n = 0;
  let seq = 0;
  for (let pas = 0; pas < 200; pas++) {
    const o = tria(ORIGENS);
    const mes = tria(MESOS);
    const m = model.get(clau(o, mes))!;
    const ids = [...m.keys()];
    const op = r();
    let que = "";
    if (op < 0.3 || ids.length === 0) {
      const codi = `${tria(RAROS).replace(/[:#]/g, "")}-${seq++}`;
      const camps = { id: codi, customer: tria(RAROS), phone: tria(RAROS), notes: tria(RAROS) };
      await sheets.crearComanda(camps, mes, null, o);
      const nova = (await llegir(o, mes)).find((x) => x.codi === codi);
      assert.ok(nova, `pas ${pas}: la comanda ${codi} no surt a ${o.nom}/${mes}`);
      assert.deepEqual([nova.customer, nova.phone, nova.notes], [camps.customer, camps.phone, camps.notes], `pas ${pas}`);
      m.set(nova.id, JSON.stringify(resum(nova)));
      que = `crear ${codi}`;
    } else if (op < 0.55) {
      // Unas o todas a otro mes de la misma bossa.
      const desti = tria(MESOS.filter((x) => x !== mes));
      const totes = r() < 0.3;
      const triats = totes ? ids : ids.filter(() => r() < 0.4).slice(0, 5);
      if (triats.length === 0) continue;
      // Las partes de una comanda se mueven juntas o no se mueven: separarlas
      // cambia su clave (#2 pasa a ser la primera) y eso no es lo que se mira.
      const codis = new Set(triats.map((id) => id.replace(/#\d+$/, "")));
      const amb = ids.filter((id) => codis.has(id.replace(/#\d+$/, "")));
      await sheets.moureComandes(amb, desti, mes);
      const md = model.get(clau(o, desti))!;
      for (const id of amb) {
        md.set(id, m.get(id)!);
        m.delete(id);
      }
      que = `moure ${amb.length} a ${desti}`;
    } else if (op < 0.7) {
      const id = tria(ids.filter((x) => !x.includes("#")));
      if (!id) continue;
      const parts = ids.filter((x) => x.startsWith(`${id}#`));
      if (parts.length > 0) continue;
      const e = await sheets.esborrarComanda(id, mes);
      assert.ok(e, `pas ${pas}: ${id} no s'ha esborrat`);
      if (r() < 0.6) {
        await sheets.restaurarComanda(id, e.full, JSON.parse(JSON.stringify(e.fila)));
        que = `esborrar i desfer ${id}`;
      } else {
        m.delete(id);
        que = `esborrar ${id}`;
      }
    } else if (op < 0.85) {
      const id = tria(ids);
      const dades = { phone: tria(RAROS), measures: tria(RAROS), customer: tria(RAROS) };
      await sheets.actualitzarComanda(id, dades, mes);
      const ara = (await llegir(o, mes)).find((x) => x.id === id)!;
      assert.deepEqual([ara.phone, ara.measures, ara.customer], [dades.phone, dades.measures, dades.customer], `pas ${pas}`);
      m.set(id, JSON.stringify(resum(ara)));
      que = `editar ${id}`;
    } else {
      const id = tria(ids);
      const status = tria(["entregado", "incidencia", "pendiente"] as const);
      await sheets.writeDeliveries([{ clientId: "x", orderId: id, status, recordedAt: new Date().toISOString(), price: status === "pendiente" ? null : 5 }], mes);
      const ara = (await llegir(o, mes)).find((x) => x.id === id)!;
      assert.equal(ara.status, status, `pas ${pas}`);
      m.set(id, JSON.stringify(resum(ara)));
      que = `${status} ${id}`;
    }
    n++;
    // Después de cada operación: cada bossa y mes, exactamente lo esperado.
    for (const oo of ORIGENS) {
      for (const mm of MESOS) {
        const real = new Map((await llegir(oo, mm)).map((x) => [x.id, JSON.stringify(resum(x))]));
        const esperat = model.get(clau(oo, mm))!;
        assert.deepEqual(
          [...real.entries()].sort(),
          [...esperat.entries()].sort(),
          `pas ${pas} (${que} a ${o.nom}/${mes}): ${oo.nom}/${mm} no quadra`,
        );
      }
    }
    if (sim.avisos.length > 0) assert.fail(`pas ${pas} (${que}): ${JSON.stringify(sim.avisos)}`);
  }
  assert.ok(n > 150, `només ${n} operacions`);
  for (const o of ORIGENS) dinsLaTaula(DOC_DE(o), "DIC 26");
});

console.log(
  fallades.length === 0
    ? "✓ scripts/check-combinacions.mts — combinacions amb 4 bosses i textos raros"
    : `\n✗ ${fallades.length} fallades:\n  - ${fallades.join("\n  - ")}`,
);
if (fallades.length > 0) process.exit(1);
