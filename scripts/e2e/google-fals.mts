/**
 * Precarga para arrancar la app ENTERA contra el Google simulado.
 *
 *   SIM_ESTAT=/ruta/estat.json NODE_OPTIONS="--import tsx --import ./scripts/e2e/google-fals.mts" \
 *     next dev --webpack
 *
 * - Sheets, Maps (geocodificar, buscar sitios) y Routes van a
 *   `SimuladorSheets`, con el estado en `SIM_ESTAT` para que los procesos de
 *   Next lo compartan y las pruebas puedan leerlo.
 * - El token de Google: google-auth-library lo pide con node-fetch, que usa
 *   `https.request`; se contesta aquí sin salir a la red.
 *
 * Nada de esto toca el código de la app: solo lo que hay debajo.
 */
import https from "node:https";
import fs from "node:fs";
import { Writable, Readable } from "node:stream";
import { SimuladorSheets } from "../simulador-sheets.mts";
import { muntarEscenari } from "./escenari.mts";

const ESTAT = process.env.SIM_ESTAT;
if (!ESTAT) throw new Error("Falta SIM_ESTAT");

const sim = new SimuladorSheets();
let llegit = 0;

function carregar() {
  if (!fs.existsSync(ESTAT!)) {
    const avui = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
    muntarEscenari(sim, avui);
    desar();
    return;
  }
  const mtime = fs.statSync(ESTAT!).mtimeMs;
  if (mtime === llegit) return;
  const dades = JSON.parse(fs.readFileSync(ESTAT!, "utf8"));
  sim.docs = new Map(dades.docs);
  sim.avisos = dades.avisos ?? [];
  // Drive (los fulls que crea la app) y cómo tiene que fallar: lo pueden
  // tocar las pruebas en el archivo, como las hojas.
  const d = dades.drive ?? {};
  sim.drive.fallada = d.fallada ?? null;
  sim.drive.correusDolents = new Set(d.correusDolents ?? []);
  sim.drive.noEsborra = d.noEsborra ?? false;
  sim.drive.noLlenca = d.noLlenca ?? false;
  sim.drive.carpetes = new Set(d.carpetes ?? []);
  sim.drive.fitxers = new Map(d.fitxers ?? []);
  sim.drive.creats = d.creats ?? 0;
  sim.acces = new Map(dades.acces ?? []);
  sim.titols = new Map(dades.titols ?? []);
  sim.restaurarId(dades.seguentId ?? 5000);
  llegit = mtime;
}

function desar() {
  const drive = {
    fallada: sim.drive.fallada,
    correusDolents: [...sim.drive.correusDolents],
    noEsborra: sim.drive.noEsborra,
    noLlenca: sim.drive.noLlenca,
    carpetes: [...sim.drive.carpetes],
    fitxers: [...sim.drive.fitxers],
    creats: sim.drive.creats,
  };
  fs.writeFileSync(
    ESTAT!,
    JSON.stringify({
      docs: [...sim.docs],
      avisos: sim.avisos,
      seguentId: sim.idActual(),
      drive,
      acces: [...sim.acces],
      titols: [...sim.titols],
    }),
  );
  llegit = fs.statSync(ESTAT!).mtimeMs;
}

// ── Sitios que conoce el buscador de direcciones falso ─────────────────────
const LLOCS = [
  { id: "ChIJ-estatut-52", nom: "Carrer de l'Estatut, 52", carrer: "Carrer de l'Estatut", num: "52", poble: "Piera", cp: "08776", lat: 41.5214, lng: 1.7489 },
  { id: "ChIJ-major-3", nom: "Carrer Major, 3", carrer: "Carrer Major", num: "3", poble: "Castellbisbal", cp: "08755", lat: 41.4757, lng: 1.9817 },
  { id: "ChIJ-montserrat-10", nom: "Avinguda de Montserrat, 10", carrer: "Avinguda de Montserrat", num: "10", poble: "Olesa de Montserrat", cp: "08640", lat: 41.545, lng: 1.894 },
  { id: "ChIJ-bricomart", nom: "Bricomart Sant Boi", carrer: "Carretera de la Santa Creu de Calafell", num: "93", poble: "Sant Boi de Llobregat", cp: "08830", lat: 41.334, lng: 2.041, negoci: true },
  { id: "ChIJ-nou-terrassa", nom: "Carrer Nou", carrer: "Carrer Nou", num: "", poble: "Terrassa", cp: "08221", lat: 41.5617, lng: 2.0089 },
];
const normalitzar = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[,.'’]/g, " ");
const json = (cos: unknown, status = 200) =>
  new Response(JSON.stringify(cos), { status, headers: { "Content-Type": "application/json" } });

// ── fetch: Google va al simulador; lo demás, como siempre ─────────────────
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const href = String(url instanceof Request ? url.url : url);
  if (/^https:\/\/routes\.googleapis\.com\//.test(href)) {
    // Una ruta creíble: el orden al revés de como llegan y 10 min por tramo.
    const cos = init?.body ? JSON.parse(String(init.body)) : {};
    const n = (cos.intermediates ?? []).length;
    return new Response(
      JSON.stringify({
        routes: [
          {
            optimizedIntermediateWaypointIndex: Array.from({ length: n }, (_, i) => n - 1 - i),
            legs: Array.from({ length: n + 1 }, () => ({ distanceMeters: 8000, duration: "600s" })),
            distanceMeters: 8000 * (n + 1),
            duration: `${600 * (n + 1)}s`,
            polyline: { encodedPolyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }
  // Places: el buscador de direcciones. Un catálogo pequeño de sitios de verdad.
  if (href.startsWith("https://places.googleapis.com/v1/places:autocomplete")) {
    const { input = "" } = init?.body ? JSON.parse(String(init.body)) : {};
    const trossos = normalitzar(input).split(/\s+/).filter(Boolean);
    const trobats = LLOCS.filter((l) => {
      const text = normalitzar(`${l.nom} ${l.carrer} ${l.num ?? ""} ${l.poble} ${l.cp}`);
      return trossos.every((t) => text.includes(t));
    });
    return json({
      suggestions: trobats.map((l) => ({
        placePrediction: {
          placeId: l.id,
          text: { text: `${l.nom}, ${l.poble}, Espanya` },
          structuredFormat: { mainText: { text: l.nom }, secondaryText: { text: `${l.poble}, Espanya` } },
        },
      })),
    });
  }
  const detall = href.match(/^https:\/\/places\.googleapis\.com\/v1\/places\/([^?]+)/);
  if (detall) {
    const l = LLOCS.find((x) => x.id === decodeURIComponent(detall[1]));
    if (!l) return json({ error: { code: 404, message: "Not found" } }, 404);
    return json({
      id: l.id,
      formattedAddress: `${l.carrer}${l.num ? `, ${l.num}` : ""}, ${l.cp} ${l.poble}, Espanya`,
      location: { latitude: l.lat, longitude: l.lng },
      displayName: { text: l.negoci ? l.nom : `${l.carrer}${l.num ? `, ${l.num}` : ""}` },
      addressComponents: [
        { longText: l.carrer, types: ["route"] },
        ...(l.num ? [{ longText: l.num, types: ["street_number"] }] : []),
        { longText: l.poble, types: ["locality"] },
        { longText: l.cp, types: ["postal_code"] },
      ],
    });
  }
  if (/^https:\/\/maps\.googleapis\.com\/maps\/api\/geocode\//.test(href)) {
    // Cualquier dirección con algo escrito se encuentra, en un punto fijo.
    const adreca = new URL(href).searchParams.get("address") ?? "";
    const ok = adreca.replace(/[\d\s,]/g, "").length > 3;
    return new Response(
      JSON.stringify(
        ok
          ? {
              status: "OK",
              results: [
                {
                  formatted_address: adreca,
                  geometry: { location: { lat: 41.5, lng: 1.9 }, location_type: "ROOFTOP" },
                  types: ["street_address"],
                  place_id: "fals-" + adreca.length,
                  partial_match: false,
                },
              ],
            }
          : { status: "ZERO_RESULTS", results: [] },
      ),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }
  if (/^https:\/\/((maps|places|sheets)\.googleapis\.com\/|www\.googleapis\.com\/drive\/)/.test(href)) {
    // E2E_LENT="NOV 26": las lecturas de ese full tardan E2E_LENT_MS (3 s),
    // para provocar que la respuesta de un mes llegue después que la de otro.
    const lent = process.env.E2E_LENT;
    if (lent && decodeURIComponent(href).includes(`'${lent}'!`)) {
      await new Promise((r) => setTimeout(r, Number(process.env.E2E_LENT_MS ?? 3000)));
    }
    carregar();
    const resposta = await sim.fetch(url, init);
    if ((init?.method ?? "GET") !== "GET" || sim.avisos.length) desar();
    return resposta;
  }
  return fetchOriginal(url as RequestInfo, init);
}) as typeof fetch;

// ── El token: node-fetch → https.request ───────────────────────────────────
const requestOriginal = https.request;
(https as unknown as { request: unknown }).request = function (...args: unknown[]) {
  const [a, b] = args as [string | URL | https.RequestOptions, https.RequestOptions | undefined];
  const host =
    typeof a === "string" || a instanceof URL ? new URL(String(a)).hostname : (a.hostname ?? a.host ?? b?.hostname);
  if (host !== "oauth2.googleapis.com") return (requestOriginal as (...x: unknown[]) => unknown).apply(https, args);
  const req = new Writable({
    write(_c, _e, cb) {
      cb();
    },
    final(cb) {
      cb();
      setImmediate(() => {
        const res = Readable.from([Buffer.from(JSON.stringify({ access_token: "fals", expires_in: 3600, token_type: "Bearer" }))]) as Readable & Record<string, unknown>;
        res.statusCode = 200;
        res.statusMessage = "OK";
        res.headers = { "content-type": "application/json" };
        res.rawHeaders = ["content-type", "application/json"];
        req.emit("response", res);
      });
    },
  }) as Writable & Record<string, unknown>;
  req.setTimeout = () => req;
  req.abort = () => {};
  req.setHeader = () => {};
  req.getHeader = () => undefined;
  return req;
};
