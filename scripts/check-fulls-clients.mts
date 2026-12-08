/**
 * Crear el full de un cliente desde la app, enlazar uno que ya existe y
 * quitárselo: todo lo que puede salir bien y todo lo que puede salir mal.
 *
 *   npm run check:fulls-clients
 *
 * Contra el simulador de Google (Sheets y Drive), con el código de verdad
 * de lib/sheets/fulls-clients.ts. Lo que se mira siempre:
 *
 * - O todo o nada. Si algo falla después de crear el documento, el
 *   documento se borra, la columna H se queda vacía y no queda ninguna
 *   bossa a medias. Si ni borrarlo se puede, el error lleva el enlace.
 * - El full nuevo es como un mes de la hoja de siempre: la pestaña del mes
 *   en curso, los mismos títulos en la fila 1, fija. Y la app lo lee y
 *   escribe en él como en cualquier otra bossa, también al cambiar de mes.
 * - Lo que dice cuando Google dice que no explica qué hacer.
 *
 * Lo que NO puede probar esto: si la cuenta de servicio de verdad tiene
 * espacio en Drive y la API de Drive activada. Eso solo se sabe pulsando el
 * botón en producción, y por eso esos dos errores dicen qué hacer.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { JWT } from "google-auth-library";
import { SimuladorSheets, serial } from "./simulador-sheets.mts";

const OFICINA = "doc-oficina-1234567890abcdefghij";
const SEGON = "doc-bricomuebles-1234567890abcdefg";
const PRIVAT = "doc-privat-1234567890abcdefghijkl";
const GREEN = "doc-greenpvc-1234567890abcdefghijk";
const MANUAL = "doc-manual-fet-a-ma-1234567890abcdef";
const COMPTE = "proves@exemple.iam.gserviceaccount.com";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
Object.assign(process.env, {
  GOOGLE_SERVICE_ACCOUNT_EMAIL: COMPTE,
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
let interceptor: ((url: string, init?: RequestInit) => Promise<Response | null>) | null = null;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const href = String(url instanceof Request ? url.url : url);
  const desviat = interceptor ? await interceptor(href, init) : null;
  return desviat ?? sim.fetch(url, init);
}) as typeof fetch;

const sheets = await import("../lib/sheets/index.ts");
const fc = await import("../lib/sheets/fulls-clients.ts");
const { oblidarPestanyes } = await import("../lib/sheets/api.ts");
const { oblidarBosses } = await import("../lib/sheets/bosses.ts");

// ── Las hojas ──────────────────────────────────────────────────────────────
const CAP = [
  "Data", "Client", "Adreça", "Població", "Telèfon", "Mides", "Nº Comanda",
  "Cost despesa Winka", "Prioritat", "Estat de l'entrega", "Column 13", "Data entrega",
  "Comentaris/Observacions", "Incidencia", "_lat", "_lng", "_geo", "_placeId", "_precisio",
];
const fila = (codi: string, client = "CLIENT") => {
  const f: unknown[] = Array(CAP.length).fill("");
  f[0] = serial(2026, 12, 4);
  f[1] = client;
  f[6] = codi;
  return f;
};

function muntar() {
  sim.docs.clear();
  sim.titols.clear();
  sim.acces.clear();
  sim.avisos = [];
  sim.crides = [];
  sim.fallarSi = null;
  sim.drive.fallada = null;
  sim.drive.correusDolents.clear();
  sim.drive.noEsborra = false;
  sim.drive.noLlenca = false;
  sim.drive.carpetes.clear();
  sim.drive.fitxers.clear();
  sim.drive.creats = 0;
  interceptor = null;
  delete process.env.GOOGLE_CARPETA_FULLS;
  oblidarPestanyes();
  oblidarBosses();
  sim.doc(OFICINA, [
    { title: "NOV 26", files: [CAP, fila("NOV-1")] },
    { title: "DIC 26", files: [CAP, fila("C260900733", "MIRIAM"), fila("INCHAUSTI", "GREEN PVC")] },
  ]);
  sim.doc(SEGON, [{ title: "DIC 26", files: [CAP, fila("1308-008525")] }]);
  sim.doc(GREEN, [{ title: "DIC 26", files: [CAP, fila("SANT CELONI")] }]);
  sim.doc(PRIVAT, [
    {
      title: "Clients",
      files: [
        ["Codi", "Nom", "NIF", "Adreça", "CP", "Població", "Província", "Full"],
        ["GRE", "Green PVC", "B2", "Av. Mas Vila 92", "17457", "Riudellots", "Girona", GREEN],
        ["0042", "Client Nou, SL", "B4", "C/ +34", "08001", "Bcn", "Bcn", ""],
        ["", "Sense Codi \"Cometes\" & Cia 🚚", "", "", "", "", "", ""],
        ["BRI", "Bricomuebles", "B1", "C/ X", "08000", "Bcn", "Bcn", ""],
      ],
    },
  ]);
}

const fallades: string[] = [];
let n = 0;
async function prova(nom: string, fn: () => Promise<void>) {
  muntar();
  n++;
  try {
    await fn();
    console.log(`  ✓ ${nom}`);
  } catch (error) {
    fallades.push(nom);
    console.log(`  ✗ ${nom}\n      ${String(error instanceof Error ? error.stack ?? error.message : error).split("\n").slice(0, 30).join("\n      ")}`);
  }
}
async function falla(fn: () => Promise<unknown>, conte: RegExp): Promise<string> {
  let missatge = "";
  await assert.rejects(fn, (e: Error) => {
    missatge = e.message;
    assert.match(e.message, conte);
    return true;
  });
  return missatge;
}

/** La H de un cliente, tal cual está guardada. */
const hDe = (nom: string) => {
  const f = sim.valors(PRIVAT, "Clients").find((r) => r[1] === nom);
  assert.ok(f, `no hi ha el client ${nom}`);
  return String(f[7] ?? "");
};
/** Que no ha quedado nada: ni documentos de Drive, ni H, ni bossa. */
async function resNoHaQuedat(nom = "Client Nou, SL") {
  assert.equal(sim.drive.fitxers.size, 0, `ha quedat un full a Drive: ${[...sim.drive.fitxers.keys()]}`);
  assert.deepEqual(
    [...sim.docs.keys()].filter((d) => d.startsWith("1sim")),
    [],
    "ha quedat un document creat",
  );
  assert.equal(hDe(nom), "", "la H no és buida");
  oblidarBosses();
  assert.equal((await sheets.origens()).length, 3, "hi ha una bossa de més");
}
const idDe = (url: string) => url.match(/\/d\/([^/]+)/)![1];
const CORREUS = "oficina@exemple.com, Client@Exemple.com";

console.log("Fulls de clients:");

// ── Piezas sin red ─────────────────────────────────────────────────────────
await prova("els correus: separadors, majúscules, repetits i el de l'app", async () => {
  assert.deepEqual(
    fc.correusPerCompartir("A@b.com; a@B.com\nc@d.es  <e@f.cat>, " + COMPTE.toUpperCase()),
    ["a@b.com", "c@d.es", "e@f.cat"],
  );
  assert.deepEqual(fc.correusPerCompartir(["x@y.com", "x@y.com "]), ["x@y.com"]);
  await falla(async () => fc.correusPerCompartir(""), /almenys un correu/);
  await falla(async () => fc.correusPerCompartir(COMPTE), /almenys un correu/);
  await falla(async () => fc.correusPerCompartir("oficina"), /no és un correu: oficina/);
  await falla(async () => fc.correusPerCompartir("a@b"), /no és un correu/);
  await falla(async () => fc.correusPerCompartir("a@@b.com"), /no és un correu/);
  await falla(
    async () => fc.correusPerCompartir(Array.from({ length: 11 }, (_, i) => `p${i}@x.com`).join(",")),
    /Com a molt 10/,
  );
});

// El JSON de Google tal cual: aquí solo se miran unas claves.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

await prova("les peticions del full nou: títols exactes, buits sense valor, més de 26 columnes", async () => {
  const cap = ["Data", "", "Nº Comanda", "=SUMA(A1)", "1/2", "'apòstrof", "  espais  ", "", ""];
  const p = fc.peticionsDelFullNou({ sheetId: 0, columnes: 26 }, "DIC 26", cap) as Json[];
  assert.equal(p.length, 2);
  assert.deepEqual(p[0].updateSheetProperties.properties, {
    sheetId: 0,
    title: "DIC 26",
    gridProperties: { frozenRowCount: 1 },
  });
  const valors = p[1].updateCells.rows[0].values;
  assert.equal(valors.length, 7, "els buits del final no es copien");
  assert.deepEqual(valors[1], { userEnteredFormat: { textFormat: { bold: true } } });
  assert.deepEqual(
    valors.filter((v: Json) => v.userEnteredValue).map((v: Json) => v.userEnteredValue.stringValue),
    ["Data", "Nº Comanda", "=SUMA(A1)", "1/2", "'apòstrof", "  espais  "],
  );
  const ample = fc.peticionsDelFullNou({ sheetId: 7, columnes: 26 }, "X", Array.from({ length: 30 }, (_, i) => `C${i}`)) as Json[];
  assert.deepEqual(ample[0], { appendDimension: { sheetId: 7, dimension: "COLUMNS", length: 4 } });
  assert.equal(fc.nomDelDocument("  Client   Nou\n SL "), "Comandes · Client Nou SL");
  assert.ok(fc.nomDelDocument("x".repeat(500)).length <= 120);
});

// ── Crear: lo que tiene que salir bien ─────────────────────────────────────
await prova("crear: full amb el mes i els títols, compartit, apuntat a la H i amb la seva bossa", async () => {
  const r = await fc.crearFullClient("0042", CORREUS);
  const id = idDe(r.full);
  assert.equal(r.pestanya, "DIC 26");
  assert.deepEqual(r.compartitAmb, ["oficina@exemple.com", "client@exemple.com"]);
  // El documento
  assert.equal(sim.titols.get(id), "Comandes · Client Nou, SL");
  const pestanyes = sim.pestanyes(id);
  assert.deepEqual(pestanyes.map((p) => p.title), ["DIC 26"], "ha de tenir només el mes");
  assert.equal(pestanyes[0].congelades, 1);
  assert.deepEqual(sim.valors(id, "DIC 26"), [CAP], "els títols no són els del full principal");
  assert.ok(CAP.every((_, c) => sim.format(id, "DIC 26", 0, c)?.negreta), "els títols no són en negreta");
  assert.deepEqual(sim.drive.fitxers.get(id)!.permisos, [
    { rol: "writer", correu: "oficina@exemple.com" },
    { rol: "writer", correu: "client@exemple.com" },
  ]);
  assert.ok(
    sim.crides.filter((c) => c.ruta.includes("/permissions")).every((c) => c.ruta.includes("sendNotificationEmail=true")),
    "Google no avisaria per correu",
  );
  // La H: la URL tal cual, como texto
  assert.equal(hDe("Client Nou, SL"), r.full);
  assert.equal(r.full, `https://docs.google.com/spreadsheets/d/${id}/edit`);
  // La bossa
  oblidarBosses();
  const bossa = (await sheets.origens()).find((o) => o.sheetId === id);
  assert.ok(bossa, "no surt la bossa nova");
  assert.equal(bossa.client, "0042");
  assert.equal(bossa.nom, "Client Nou, SL");
  // Una comanda en ella, y se lee
  await sheets.crearComanda({ id: "00123", phone: "+34 600" }, "DIC 26", null, bossa);
  const s = await sheets.readSheet("DIC 26", bossa);
  assert.equal(s.orders.length, 1);
  assert.equal(s.orders[0].id, `${bossa.id}:00123`);
  assert.equal(s.orders[0].codi, "00123");
  assert.equal(s.orders[0].billingClient, "0042");
  // La pantalla lo ve
  const estat = await fc.estatFulls();
  assert.equal(estat.compte, COMPTE);
  assert.equal(estat.clients.find((c) => c.clau === "0042")?.full, r.full);
  assert.deepEqual(sim.avisos, []);
});

await prova("el mes següent: el full nou també estrena GEN 27 amb els títols", async () => {
  const r = await fc.crearFullClient("0042", CORREUS);
  const id = idDe(r.full);
  await sheets.crearSeguentFull("GEN 27");
  oblidarBosses();
  const bossa = (await sheets.origens()).find((o) => o.sheetId === id)!;
  await sheets.readSheet("GEN 27", bossa);
  assert.deepEqual(sim.pestanyes(id).map((p) => p.title), ["DIC 26", "GEN 27"]);
  assert.deepEqual(sim.valors(id, "GEN 27")[0], CAP);
  await sheets.crearComanda({ id: "G-1" }, "GEN 27", null, bossa);
  assert.equal((await sheets.readSheet("GEN 27", bossa)).orders[0].codi, "G-1");
});

await prova("client sense codi: es troba pel nom, amb cometes, & i emojis", async () => {
  const nom = "Sense Codi \"Cometes\" & Cia 🚚";
  const r = await fc.crearFullClient(nom.toUpperCase(), "a@b.com");
  assert.equal(hDe(nom), r.full);
  assert.equal(sim.titols.get(idDe(r.full)), `Comandes · ${nom}`);
  oblidarBosses();
  assert.equal((await sheets.origens()).find((o) => o.sheetId === idDe(r.full))?.client, nom);
});

await prova("títols de l'oficina a la fila 2 (DIC 26 amb una fila en blanc a dalt): al full nou, a la 1", async () => {
  sim.valors(OFICINA, "DIC 26").unshift([]);
  const r = await fc.crearFullClient("0042", CORREUS);
  assert.deepEqual(sim.valors(idDe(r.full), "DIC 26"), [CAP]);
});

await prova("més de 26 títols: s'afegeixen columnes i hi caben tots", async () => {
  const ample = [...CAP, ...Array.from({ length: 12 }, (_, i) => `Extra ${i}`)];
  sim.valors(OFICINA, "DIC 26")[0] = ample;
  const r = await fc.crearFullClient("0042", CORREUS);
  assert.deepEqual(sim.valors(idDe(r.full), "DIC 26"), [ample]);
});

await prova("una carpeta (GOOGLE_CARPETA_FULLS, p. ex. d'una unitat compartida): es crea a dins", async () => {
  sim.drive.carpetes.add("carpeta-unitat-compartida");
  // El enlace de la carpeta tal como sale en Drive, o el ID suelto.
  process.env.GOOGLE_CARPETA_FULLS = "https://drive.google.com/drive/u/0/folders/carpeta-unitat-compartida?usp=sharing";
  const r = await fc.crearFullClient("0042", CORREUS);
  assert.equal(sim.drive.fitxers.get(idDe(r.full))!.carpeta, "carpeta-unitat-compartida");
  assert.equal(fc.carpetaDe("  carpeta-x  "), "carpeta-x");
  assert.equal(fc.carpetaDe("https://drive.google.com/open?id=carpeta-y"), "carpeta-y");
  assert.ok(sim.crides.some((c) => c.ruta.startsWith("drive:?") && c.ruta.includes("supportsAllDrives=true")));
});

await prova("Google dona 429 a Drive dues vegades: es torna a provar i surt bé", async () => {
  let vegades = 0;
  interceptor = async (url, init) => {
    if (url.startsWith("https://www.googleapis.com/drive/v3/files?") && init?.method === "POST" && vegades < 2) {
      vegades++;
      return new Response(JSON.stringify({ error: { code: 429, message: "Rate Limit Exceeded" } }), { status: 429 });
    }
    return null;
  };
  const r = await fc.crearFullClient("0042", CORREUS);
  assert.equal(vegades, 2);
  assert.equal(sim.drive.fitxers.size, 1);
  assert.equal(hDe("Client Nou, SL"), r.full);
});

await prova("Sheets encara no veu el full acabat de crear (404): s'espera i surt bé", async () => {
  let vegades = 0;
  interceptor = async (url) => {
    if (url.includes("/spreadsheets/1sim") && url.includes("fields=sheets.properties") && vegades < 1) {
      vegades++;
      return new Response(JSON.stringify({ error: { code: 404, message: "Requested entity was not found." } }), { status: 404 });
    }
    return null;
  };
  const r = await fc.crearFullClient("0042", CORREUS);
  assert.equal(vegades, 1);
  assert.deepEqual(sim.valors(idDe(r.full), "DIC 26"), [CAP]);
});

await prova("crear-ne per a tres clients seguits: cada un la seva bossa, sense trepitjar-se", async () => {
  const a = await fc.crearFullClient("0042", CORREUS);
  const b = await fc.crearFullClient("BRI", "brico@exemple.com");
  const c = await fc.crearFullClient("Sense Codi \"Cometes\" & Cia 🚚", "x@y.com");
  oblidarBosses();
  const o = await sheets.origens();
  // En el orden de la lista de clientes (0042, el sin código, BRI). BRI apunta a
  // un full nuevo; el segundo del entorno sigue siendo su propia bossa.
  assert.deepEqual(
    o.map((x) => x.sheetId),
    [OFICINA, SEGON, GREEN, idDe(a.full), idDe(c.full), idDe(b.full)],
  );
  assert.equal(new Set(o.map((x) => x.id)).size, o.length, "dues bosses amb el mateix id");
  assert.equal(hDe("Green PVC"), GREEN, "s'ha tocat la H d'un altre client");
});

await prova("desar la llista de clients després (canviar el nom, reordenar, afegir-ne): el full segueix el seu client", async () => {
  const r = await fc.crearFullClient("0042", CORREUS);
  const clients = await sheets.readClients();
  const nou = clients.find((c) => c.codigo === "0042")!;
  await sheets.writeClients([
    { ...nou, nombre: "Client Nou Renombrat, SL" },
    ...clients.filter((c) => c !== nou),
    { codigo: "999", nombre: "Un altre", nif: "", direccion: "", cp: "", poblacion: "", provincia: "" },
  ]);
  assert.equal(hDe("Client Nou Renombrat, SL"), r.full);
  assert.equal(hDe("Un altre"), "");
  assert.equal(hDe("Green PVC"), GREEN);
});

// ── Crear: lo que Google puede negar ───────────────────────────────────────
await prova("compte de servei sense espai a Drive: diu què fer, no crea res i després es pot tornar a provar", async () => {
  sim.drive.fallada = "quota";
  const m = await falla(() => fc.crearFullClient("0042", CORREUS), /no té espai a Drive/);
  assert.match(m, new RegExp(COMPTE.replace(/\./g, "\\.")), "no diu amb quin compte compartir-lo");
  assert.match(m, /enganxa'n l'enllaç/);
  await resNoHaQuedat();
  sim.drive.fallada = null;
  const r = await fc.crearFullClient("0042", CORREUS);
  assert.equal(hDe("Client Nou, SL"), r.full);
});

await prova("API de Drive sense activar: dona l'enllaç per activar-la i no crea res", async () => {
  sim.drive.fallada = "desactivada";
  const m = await falla(() => fc.crearFullClient("0042", CORREUS), /Google Drive API/);
  assert.match(m, /https:\/\/console\.developers\.google\.com\/apis\/api\/drive\.googleapis\.com\/overview\?project=123456789 i espera/);
  await resNoHaQuedat();
});

await prova("permís insuficient (scope): ho diu i proposa enganxar l'enllaç", async () => {
  sim.drive.fallada = "abast";
  await falla(() => fc.crearFullClient("0042", CORREUS), /no deixa l'app fer això amb Drive.*enganxa'n l'enllaç/);
  await resNoHaQuedat();
});

await prova("un correu amb què Google no deixa compartir: s'esborra el full i diu quin", async () => {
  sim.drive.correusDolents.add("client@exemple.com");
  const m = await falla(() => fc.crearFullClient("0042", CORREUS), /No s'ha pogut compartir amb client@exemple\.com/);
  assert.match(m, /No ha quedat cap full a mitges/);
  await resNoHaQuedat();
});

await prova("Google falla preparant el full (503): s'esborra i es pot tornar a provar", async () => {
  sim.fallarSi = (metode, ruta) => metode === "POST" && ruta.startsWith("1sim") && ruta.includes(":batchUpdate");
  await falla(() => fc.crearFullClient("0042", CORREUS), /Google ha fallat a mig camí.*No ha quedat cap full a mitges/);
  await resNoHaQuedat();
  sim.fallarSi = null;
  await fc.crearFullClient("0042", CORREUS);
  assert.equal(sim.drive.fitxers.size, 1);
});

await prova("Google falla apuntant la H: s'esborra el full", async () => {
  sim.fallarSi = (metode, ruta) => metode === "PUT" && ruta.startsWith(PRIVAT) && ruta.includes("'Clients'!H");
  await falla(() => fc.crearFullClient("0042", CORREUS), /No ha quedat cap full a mitges/);
  await resNoHaQuedat();
});

await prova("no es pot esborrar (unitat compartida sense ser Gestor): va a la paperera", async () => {
  sim.drive.correusDolents.add("client@exemple.com");
  sim.drive.noEsborra = true;
  await falla(() => fc.crearFullClient("0042", CORREUS), /No ha quedat cap full a mitges/);
  await resNoHaQuedat();
  assert.ok(sim.crides.some((c) => c.metode === "PATCH" && c.ruta.startsWith("drive:1sim")));
});

await prova("i si tampoc es pot llençar: l'error porta l'enllaç del full, i es pot enganxar", async () => {
  sim.drive.correusDolents.add("client@exemple.com");
  sim.drive.noEsborra = true;
  sim.drive.noLlenca = true;
  const m = await falla(() => fc.crearFullClient("0042", CORREUS), /no s'ha pogut esborrar: https:\/\/docs\.google\.com\/spreadsheets\/d\/1sim/);
  assert.equal(hDe("Client Nou, SL"), "");
  const url = m.match(/https:\/\/\S+\/edit/)![0];
  await fc.enllacarFull("0042", url);
  assert.equal(hDe("Client Nou, SL"), url);
});

await prova("esborren el client des d'un altre mòbil mentre es crea: s'esborra el full", async () => {
  interceptor = async (url, init) => {
    if (url.startsWith("https://www.googleapis.com/drive/v3/files?") && init?.method === "POST") {
      const resposta = await sim.fetch(url, init);
      interceptor = null;
      await sheets.writeClients((await sheets.readClients()).filter((c) => c.codigo !== "0042"));
      return resposta;
    }
    return null;
  };
  await falla(() => fc.crearFullClient("0042", CORREUS), /ja no és a la llista.*No ha quedat cap full a mitges/);
  assert.equal(sim.drive.fitxers.size, 0);
});

await prova("algú l'enllaça a mà mentre es crea: no es trepitja i s'esborra el nou", async () => {
  interceptor = async (url, init) => {
    if (url.includes("/permissions") && init?.method === "POST") {
      interceptor = null;
      sim.valors(PRIVAT, "Clients")[2][7] = MANUAL;
    }
    return null;
  };
  await falla(() => fc.crearFullClient("0042", CORREUS), /ja té un full/);
  assert.equal(hDe("Client Nou, SL"), MANUAL);
  assert.equal(sim.drive.fitxers.size, 0);
});

await prova("doble toc: dues peticions a la vegada creen un sol full", async () => {
  const [a, b] = await Promise.allSettled([
    fc.crearFullClient("0042", CORREUS),
    fc.crearFullClient("0042", CORREUS),
  ]);
  assert.equal(a.status, "fulfilled");
  assert.equal(b.status, "rejected");
  assert.match((b as PromiseRejectedResult).reason.message, /Ja s'està creant/);
  assert.equal(sim.drive.creats > 0 && sim.drive.fitxers.size, 1);
  // I després, el segon intent diu que ja en té.
  await falla(() => fc.crearFullClient("0042", CORREUS), /ja té full/);
});

await prova("abans de crear res: client sense desar, client que ja en té, mes sense títols", async () => {
  await falla(() => fc.crearFullClient("NO-EXISTEIX", CORREUS), /Desa primer el client/);
  await falla(() => fc.crearFullClient("GRE", CORREUS), /Green PVC ja té full/);
  await falla(() => fc.crearFullClient("0042", "no-es-un-correu"), /no és un correu/);
  sim.valors(OFICINA, "DIC 26").splice(0, 3);
  await falla(() => fc.crearFullClient("0042", CORREUS), /no té títols per copiar/);
  assert.equal(sim.drive.creats, 0, "s'ha arribat a crear un document");
  assert.equal(sim.crides.filter((c) => c.ruta.startsWith("drive:")).length, 0);
});

await prova("carpeta que no existeix: ho diu i no crea res", async () => {
  process.env.GOOGLE_CARPETA_FULLS = "carpeta-que-no-hi-es";
  await falla(() => fc.crearFullClient("0042", CORREUS), /GOOGLE_CARPETA_FULLS no existeix/);
  await resNoHaQuedat();
});

// ── Enlazar uno que ya existe ──────────────────────────────────────────────
await prova("enllaçar un full fet a mà: totes les formes de l'enllaç, i les comandes surten", async () => {
  for (const enllac of [
    `https://docs.google.com/spreadsheets/d/${MANUAL}/edit#gid=0`,
    `https://docs.google.com/spreadsheets/u/1/d/${MANUAL}/edit?usp=sharing`,
    `  ${MANUAL}  `,
  ]) {
    muntar();
    sim.doc(MANUAL, [{ title: "DIC 26", files: [CAP, fila("M-1"), fila("M-2")] }]);
    const r = await fc.enllacarFull("0042", enllac);
    assert.equal(r.full, `https://docs.google.com/spreadsheets/d/${MANUAL}/edit`);
    assert.equal(hDe("Client Nou, SL"), r.full);
    oblidarBosses();
    const bossa = (await sheets.origens()).find((o) => o.sheetId === MANUAL)!;
    assert.deepEqual((await sheets.readSheet("DIC 26", bossa)).orders.map((o) => o.codi), ["M-1", "M-2"]);
  }
  // Comprobar el permiso de escribir no cambia ni una celda ni el título.
  assert.deepEqual(sim.valors(MANUAL, "DIC 26").slice(1).map((f) => f[6]), ["M-1", "M-2"]);
  assert.equal(sim.titols.get(MANUAL) ?? MANUAL, MANUAL);
});

await prova("enllaçar un full buit (només «Full 1»): la primera lectura hi crea DIC 26 amb els títols", async () => {
  sim.doc(MANUAL, [{ title: "Full 1" }]);
  await fc.enllacarFull("0042", MANUAL);
  oblidarBosses();
  const bossa = (await sheets.origens()).find((o) => o.sheetId === MANUAL)!;
  await sheets.readSheet(undefined, bossa);
  assert.deepEqual(sim.valors(MANUAL, "DIC 26")[0], CAP);
  await sheets.crearComanda({ id: "N-1" }, "DIC 26", null, bossa);
  assert.equal((await sheets.readSheet("DIC 26", bossa)).orders[0].codi, "N-1");
});

await prova("enllaçar: sense compartir, només lector, inexistent o text qualsevol diuen què passa", async () => {
  sim.doc(MANUAL, [{ title: "DIC 26", files: [CAP] }]);
  sim.acces.set(MANUAL, "cap");
  await falla(() => fc.enllacarFull("0042", MANUAL), new RegExp(`Comparteix-lo com a Editor amb ${COMPTE.replace(/\./g, "\\.")}`));
  sim.acces.set(MANUAL, "lector");
  await falla(() => fc.enllacarFull("0042", MANUAL), /pot llegir aquest full però no escriure-hi/);
  await falla(() => fc.enllacarFull("0042", "doc-que-no-existeix-1234567890abc"), /No hi ha cap full amb aquest enllaç/);
  await falla(() => fc.enllacarFull("0042", "hola"), /no sembla l'enllaç d'un full/);
  await falla(() => fc.enllacarFull("0042", "https://drive.google.com/file/d/abc/view"), /no sembla l'enllaç/);
  assert.equal(hDe("Client Nou, SL"), "");
});

await prova("enllaçar: el full principal, el privat o el d'un altre client no", async () => {
  await falla(() => fc.enllacarFull("0042", OFICINA), /full principal/);
  await falla(() => fc.enllacarFull("0042", PRIVAT), /document privat/);
  await falla(() => fc.enllacarFull("0042", `https://docs.google.com/spreadsheets/d/${GREEN}/edit`), /ja és de Green PVC/);
  await falla(() => fc.enllacarFull("GRE", OFICINA), /full principal/);
  sim.doc(MANUAL, [{ title: "DIC 26", files: [CAP] }]);
  await falla(() => fc.enllacarFull("GRE", MANUAL), /Green PVC ja té full/);
  assert.equal(hDe("Client Nou, SL"), "");
  assert.equal(hDe("Green PVC"), GREEN);
});

await prova("enllaçar el segon full de l'entorn al seu client (Bricomuebles): és dir de qui és", async () => {
  await fc.enllacarFull("BRI", SEGON);
  oblidarBosses();
  const o = await sheets.origens();
  assert.equal(o.length, 3, "el segon full surt dues vegades");
  assert.equal(o.find((x) => x.sheetId === SEGON)?.client, "BRI");
});

// ── Quitar ─────────────────────────────────────────────────────────────────
await prova("treure el full: la bossa desapareix, el document es queda, i es pot tornar a enllaçar", async () => {
  const r = await fc.crearFullClient("0042", CORREUS);
  const id = idDe(r.full);
  oblidarBosses();
  const bossa = (await sheets.origens()).find((o) => o.sheetId === id)!;
  await sheets.crearComanda({ id: "T-1" }, "DIC 26", null, bossa);
  await fc.treureFull("0042");
  assert.equal(hDe("Client Nou, SL"), "");
  oblidarBosses();
  assert.equal((await sheets.origens()).some((o) => o.sheetId === id), false);
  assert.ok(sim.drive.fitxers.has(id), "s'ha esborrat el document");
  assert.equal(sim.valors(id, "DIC 26")[1][6], "T-1");
  // Treure-ho dues vegades no falla.
  await fc.treureFull("0042");
  // Tornar a enllaçar: la mateixa bossa, el mateix id, les mateixes comandes.
  await fc.enllacarFull("0042", r.full);
  oblidarBosses();
  const tornada = (await sheets.origens()).find((o) => o.sheetId === id)!;
  assert.equal(tornada.id, bossa.id);
  assert.equal((await sheets.readSheet("DIC 26", tornada)).orders[0].id, `${bossa.id}:T-1`);
  await falla(() => fc.treureFull("NO-EXISTEIX"), /ja no és al document/);
});

// ── Muchas a la vez ────────────────────────────────────────────────────────
await prova("30 clients nous amb full: tots diferents i tots llegibles", async () => {
  const nous = Array.from({ length: 30 }, (_, i) => ({
    codigo: `N${String(i).padStart(2, "0")}`,
    nombre: `Nou ${i}`,
    nif: "", direccion: "", cp: "", poblacion: "", provincia: "",
  }));
  await sheets.writeClients([...(await sheets.readClients()), ...nous]);
  for (const c of nous) await fc.crearFullClient(c.codigo, `${c.codigo.toLowerCase()}@exemple.com`);
  oblidarBosses();
  const o = await sheets.origens();
  assert.equal(o.length, 3 + 30);
  assert.equal(new Set(o.map((x) => x.id)).size, o.length);
  for (const b of o.slice(3)) assert.equal((await sheets.readSheet("DIC 26", b)).orders.length, 0);
  assert.equal(sim.drive.fitxers.size, 30);
});

console.log(fallades.length === 0 ? `\nTot bé (${n} proves).` : `\n${fallades.length} de ${n} han fallat.`);
process.exit(fallades.length === 0 ? 0 : 1);
