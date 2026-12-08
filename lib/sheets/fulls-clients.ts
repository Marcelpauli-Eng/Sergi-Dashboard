/**
 * El full de comandas de un cliente: crearlo desde la app, enlazar uno que ya
 * existe, o quitárselo.
 *
 * Un cliente con full tiene su propia bossa en el calendario: sus comandas
 * salen con su etiqueta y se le facturan a él (ver lib/clients.ts). Hasta
 * ahora el full se creaba a mano y se pegaba su URL en la columna H de
 * "Clients". Esto hace lo mismo desde Ajustos → Facturació.
 *
 * Crear, en este orden, y o todo o nada:
 *
 *  1. Comprobar que el cliente está guardado y no tiene full, y leer los
 *     títulos del mes en curso de la hoja de siempre. Si algo de eso falla,
 *     no se ha creado nada todavía.
 *  2. Crear el documento con la API de Drive. Es lo único que Google puede
 *     negar por motivos que no son de la app: la API de Drive sin activar en
 *     el proyecto, o la cuenta de servicio sin espacio (las cuentas de
 *     servicio nuevas no tienen: ver `explicar`).
 *  3. Dejarle una pestaña con el nombre del mes de la hoja de siempre, sus
 *     mismos títulos en la fila 1, fija y en negrita.
 *  4. Compartirlo como Editor con los correos que se digan. Un full que solo
 *     ve la cuenta de servicio no lo puede abrir nadie de la oficina.
 *  5. Apuntarlo en la columna H del cliente.
 *
 * Si falla del 3 en adelante, se borra el documento: no queda un full a
 * medias, ni compartido sin apuntar, ni apuntado sin compartir. Si ni
 * borrarlo se puede, el error lleva el enlace para que nadie lo busque.
 *
 * El documento es de la cuenta de servicio (lo ha creado ella) y la oficina
 * es Editora. Puede escribir, compartirlo con quien quiera y copiarlo; lo
 * que no puede es borrarlo.
 */
import "server-only";
import { ErrorAccionable, env } from "../env";
import { sheetIdFrom } from "../sheet-tab";
import { llegirCapcalera, oblidarPestanyes, sheetsFetch } from "./api";
import { origenPrincipal, resolverPestanya } from "./bosses";
import { ErrorDrive, driveFetch } from "./drive";
import { type FullDeClient, readFullsClients, trobarClient, writeFullClient } from "./facturacio";

/** La URL que se apunta en la H y que se enseña para abrirlo. */
export function urlDelFull(sheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
}

/** El ID de una carpeta de Drive, venga como enlace (…/folders/<ID>) o suelto. */
export function carpetaDe(cru: string): string {
  const net = cru.trim();
  return net.match(/\/folders\/([A-Za-z0-9_-]+)/)?.[1] ?? net.match(/[?&]id=([A-Za-z0-9_-]+)/)?.[1] ?? net;
}

/**
 * Deshace un documento a medio crear: se borra, y si borrar no se puede (en
 * una unidad compartida solo los Gestores borran del todo), a la papelera.
 * `true` si ha desaparecido de una manera u otra.
 */
async function desferFull(id: string): Promise<boolean> {
  try {
    await driveFetch(`/files/${id}?supportsAllDrives=true`, { method: "DELETE" });
    return true;
  } catch (error) {
    console.error(`No s'ha pogut esborrar el full a mig crear ${id}:`, error);
  }
  try {
    await driveFetch(`/files/${id}?supportsAllDrives=true&fields=id`, {
      method: "PATCH",
      body: JSON.stringify({ trashed: true }),
    });
    return true;
  } catch (error) {
    console.error(`Tampoc s'ha pogut llençar a la paperera ${id}:`, error);
    return false;
  }
}

/** El ID de lo que hay en una H (una URL o el ID suelto), o `null` si está vacía. */
function idDe(full: string): string | null {
  return full.trim() === "" ? null : sheetIdFrom(full);
}

/** Lo que enseña la pantalla de cada cliente. */
export interface EstatFull {
  clau: string;
  nom: string;
  /** La URL para abrirlo; "" si no tiene. */
  full: string;
}

export async function estatFulls(): Promise<{ compte: string; clients: EstatFull[] }> {
  const fulls = await readFullsClients();
  return {
    compte: env.google.serviceAccountEmail,
    clients: fulls.map((f) => {
      const id = idDe(f.full);
      return { clau: f.clau, nom: f.client.nombre, full: id ? urlDelFull(id) : "" };
    }),
  };
}

/* ── Los correos con los que se comparte ────────────────────────────────── */

const MAX_CORREUS = 10;

/**
 * Los correos que ha escrito la oficina, limpios: en minúsculas, sin
 * repetir y sin el de la propia cuenta de servicio, que ya es la dueña.
 * Separados por comas, puntos y coma, espacios o saltos de línea, que es
 * como salen al copiarlos de cualquier sitio.
 */
export function correusPerCompartir(cru: string | readonly string[]): string[] {
  const trossos = (typeof cru === "string" ? [cru] : [...cru])
    .flatMap((c) => c.split(/[\s,;]+/))
    .map((c) => c.trim().replace(/^<|>$/g, "").toLowerCase())
    .filter(Boolean);
  const dolents = trossos.filter((c) => !/^[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}$/i.test(c));
  if (dolents.length > 0) {
    throw new ErrorAccionable(`Això no és un correu: ${dolents.join(", ")}.`);
  }
  const propi = env.google.serviceAccountEmail.toLowerCase();
  const correus = [...new Set(trossos)].filter((c) => c !== propi);
  if (correus.length === 0) {
    throw new ErrorAccionable(
      "Posa almenys un correu de qui ha d'obrir el full (el teu o el de l'oficina): " +
        "si no, només el veuria l'app.",
    );
  }
  if (correus.length > MAX_CORREUS) {
    throw new ErrorAccionable(`Com a molt ${MAX_CORREUS} correus. Els altres els pots afegir des del mateix full.`);
  }
  return correus;
}

/* ── Qué decir cuando Google dice que no ────────────────────────────────── */

/**
 * El error de Google, contado para quien está delante del móvil.
 *
 * Los dos de la cuenta, que no son un fallo de la app y no se arreglan
 * reintentando, dicen exactamente qué hacer:
 *
 * - La API de Drive sin activar: el proyecto de Google Cloud se montó solo
 *   con la de Sheets (docs/GOOGLE-SETUP.md). Google da el enlace para
 *   activarla, y se enseña.
 * - Sin espacio: las cuentas de servicio no tienen espacio propio en Drive
 *   (las creadas desde 2025 tienen 0), así que no pueden ser dueñas de nada.
 *   Entonces la salida es la de siempre: crear el full a mano, compartirlo
 *   con la cuenta de servicio y pegar el enlace (`enllacarFull`). O una
 *   carpeta de una unidad compartida (`GOOGLE_CARPETA_FULLS`), que tiene su
 *   propio espacio.
 */
export function explicar(error: unknown, correu?: string): Error {
  if (!(error instanceof ErrorDrive)) return error instanceof Error ? error : new Error(String(error));
  const compte = env.google.serviceAccountEmail;
  if (error.te("accessNotConfigured", "SERVICE_DISABLED")) {
    return new ErrorAccionable(
      "Falta activar la «Google Drive API» al projecte de Google de l'app. " +
        (error.activar
          ? `Prem «Habilitar» a ${error.activar} i espera un parell de minuts abans de tornar-ho a provar.`
          : "Ves a console.cloud.google.com → APIs i serveis → Biblioteca, busca «Google Drive API» i prem «Habilitar».") +
        " Mentrestant, pots crear el full tu i enganxar-ne l'enllaç.",
    );
  }
  if (error.te("storageQuotaExceeded")) {
    return new ErrorAccionable(
      "Google no deixa que l'app tingui fulls propis: el seu compte no té espai a Drive. " +
        `Crea el full tu des del teu Drive, comparteix-lo com a Editor amb ${compte} ` +
        "i enganxa'n l'enllaç aquí sota.",
    );
  }
  if (error.te("insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT", "insufficientFilePermissions")) {
    return new ErrorAccionable(
      `Google no deixa l'app fer això amb Drive (${error.detall.slice(0, 160)}). ` +
        `Crea el full tu, comparteix-lo com a Editor amb ${compte} i enganxa'n l'enllaç.`,
    );
  }
  if (correu && error.status === 400) {
    return new ErrorAccionable(`No s'ha pogut compartir amb ${correu}: ${error.detall.slice(0, 200)}.`);
  }
  return error;
}

/* ── Crear ──────────────────────────────────────────────────────────────── */

/** Los clientes a los que se les está creando el full ahora mismo, en este servidor. */
const enCurs = new Set<string>();

/**
 * Las peticiones que dejan el documento recién creado como una pestaña de
 * mes de la hoja de siempre: su nombre, los títulos en la fila 1 —como
 * texto, tal cual, que "Nº Comanda" o "_lat" no se tienen que interpretar—,
 * fija y en negrita.
 *
 * Sin leer nada ni hablar con Google: se comprueba en
 * scripts/check-fulls-clients.mts.
 */
export function peticionsDelFullNou(
  pestanya: { sheetId: number; columnes: number },
  titol: string,
  capcalera: readonly unknown[],
): unknown[] {
  const titols = capcalera.map((v) => String(v ?? ""));
  while (titols.length > 0 && titols[titols.length - 1].trim() === "") titols.pop();
  const peticions: unknown[] = [];
  // Un documento nuevo trae 26 columnas (A-Z); una cabecera más ancha no cabe.
  if (titols.length > pestanya.columnes) {
    peticions.push({
      appendDimension: { sheetId: pestanya.sheetId, dimension: "COLUMNS", length: titols.length - pestanya.columnes },
    });
  }
  peticions.push(
    {
      updateSheetProperties: {
        properties: { sheetId: pestanya.sheetId, title: titol, gridProperties: { frozenRowCount: 1 } },
        fields: "title,gridProperties.frozenRowCount",
      },
    },
    {
      updateCells: {
        start: { sheetId: pestanya.sheetId, rowIndex: 0, columnIndex: 0 },
        rows: [
          {
            values: titols.map((t) => ({
              // Una columna sin título se queda vacía, no con un texto "".
              ...(t === "" ? {} : { userEnteredValue: { stringValue: t } }),
              userEnteredFormat: { textFormat: { bold: true } },
            })),
          },
        ],
        fields: "userEnteredValue,userEnteredFormat.textFormat.bold",
      },
    },
  );
  return peticions;
}

/** El nombre del documento en Drive. */
export function nomDelDocument(client: string): string {
  const net = client.replace(/\s+/g, " ").trim();
  return `Comandes · ${net}`.slice(0, 120);
}

export interface FullCreat {
  clau: string;
  full: string;
  pestanya: string;
  compartitAmb: string[];
}

/**
 * Crea el full del cliente `clau`, lo comparte con `correus` y lo apunta.
 * Ver la cabecera del archivo: o todo o nada.
 */
export async function crearFullClient(clau: string, correus: string | readonly string[]): Promise<FullCreat> {
  const compartir = correusPerCompartir(correus);
  const clauNeta = clau.trim().toLowerCase();
  if (enCurs.has(clauNeta)) {
    throw new ErrorAccionable("Ja s'està creant el full d'aquest client. Espera un moment.");
  }
  enCurs.add(clauNeta);
  try {
    const client = senseFull(await readFullsClients(), clau);

    // Lo de la hoja de siempre, antes de crear nada: si falla, no hay nada que deshacer.
    const pestanya = await resolverPestanya(origenPrincipal());
    const capcalera = await llegirCapcalera(pestanya, origenPrincipal().sheetId);
    if (!capcalera.some((v) => String(v ?? "").trim() !== "")) {
      throw new ErrorAccionable(`El full ${pestanya} del document principal no té títols per copiar.`);
    }

    const carpeta = process.env.GOOGLE_CARPETA_FULLS?.trim();
    let creat: { id?: string };
    try {
      creat = (await driveFetch(`/files?fields=id&supportsAllDrives=true`, {
        method: "POST",
        body: JSON.stringify({
          name: nomDelDocument(client.client.nombre),
          mimeType: "application/vnd.google-apps.spreadsheet",
          ...(carpeta ? { parents: [carpetaDe(carpeta)] } : {}),
        }),
      })) as { id?: string };
    } catch (error) {
      if (carpeta && error instanceof ErrorDrive && error.status === 404) {
        throw new ErrorAccionable(
          `La carpeta de GOOGLE_CARPETA_FULLS no existeix o no està compartida amb ${env.google.serviceAccountEmail}.`,
        );
      }
      throw explicar(error);
    }
    const id = creat.id;
    if (!id) throw new Error("Google Drive ha creat el full però no n'ha tornat l'identificador.");

    try {
      await prepararFull(id, pestanya, capcalera);
      for (const correu of compartir) {
        await driveFetch(
          `/files/${id}/permissions?sendNotificationEmail=true&supportsAllDrives=true&fields=id`,
          {
            method: "POST",
            body: JSON.stringify({
              role: "writer",
              type: "user",
              emailAddress: correu,
            }),
          },
        ).catch((error: unknown) => {
          throw explicar(error, correu);
        });
      }
      await writeFullClient(clau, urlDelFull(id), client.full);
    } catch (error) {
      const esborrat = await desferFull(id);
      const motiu = explicar(error);
      const perQue =
        motiu instanceof ErrorAccionable
          ? motiu.message
          : `Google ha fallat a mig camí (${motiu.message.slice(0, 200)}). Torna-ho a provar.`;
      throw new ErrorAccionable(
        esborrat
          ? `${perQue} No ha quedat cap full a mitges.`
          : `${perQue} El full s'havia creat i no s'ha pogut esborrar: ${urlDelFull(id)} ` +
              "(pots enganxar-ne l'enllaç aquí o esborrar-lo des de Drive).",
      );
    } finally {
      oblidarPestanyes(id);
    }

    console.warn(`Creat el full de "${client.client.nombre}" (${id}), compartit amb ${compartir.length}.`);
    return { clau: client.clau, full: urlDelFull(id), pestanya, compartitAmb: compartir };
  } finally {
    enCurs.delete(clauNeta);
  }
}

/** El cliente guardado y sin full, o un error que dice por qué no. */
function senseFull(fulls: FullDeClient[], clau: string): FullDeClient {
  const client = trobarClient(fulls, clau);
  if (!client) {
    throw new ErrorAccionable("Desa primer el client: encara no és al document.");
  }
  if (client.full !== "") {
    throw new ErrorAccionable(`${client.client.nombre} ja té full. Si en vols un altre, treu-li primer aquest.`);
  }
  return client;
}

/**
 * Del documento recién creado, deja su única pestaña como una de mes. Se
 * lee primero cuál es: en uno nuevo es la 0 y se llama "Sheet1" o "Hoja 1"
 * según el idioma de la cuenta, y no hace falta adivinarlo.
 */
async function prepararFull(id: string, pestanya: string, capcalera: unknown[]): Promise<void> {
  let props: { sheets?: { properties?: { sheetId?: number; gridProperties?: { columnCount?: number } } }[] } = {};
  // Drive acaba de crearlo; si Sheets aún no lo ve, se espera un poco.
  for (const espera of [0, 800, 2_000]) {
    if (espera) await new Promise((fet) => setTimeout(fet, espera));
    try {
      props = (await sheetsFetch(
        "?fields=sheets.properties(sheetId,gridProperties.columnCount)",
        undefined,
        id,
      )) as typeof props;
      break;
    } catch (error) {
      if (!String(error).includes("respondió 404") || espera === 2_000) throw error;
    }
  }
  const primera = props.sheets?.[0]?.properties;
  if (primera?.sheetId === undefined) throw new Error("El full nou no té cap pestanya.");
  await sheetsFetch(
    ":batchUpdate",
    {
      method: "POST",
      body: JSON.stringify({
        requests: peticionsDelFullNou(
          { sheetId: primera.sheetId, columnes: primera.gridProperties?.columnCount ?? 26 },
          pestanya,
          capcalera,
        ),
      }),
    },
    id,
  );
}

/* ── Enlazar uno que ya existe, y quitarlo ───────────────────────────────── */

/**
 * Apunta como full del cliente uno que ya existe: el que la oficina ha creado
 * a mano, porque Google no deja crearlo a la app o porque ya lo tenían.
 *
 * Antes de apuntarlo se comprueba lo que haría fallar la bossa después, y se
 * dice ahora, delante de quien lo puede arreglar: que la app lo pueda abrir
 * y escribir en él, y que no sea uno que ya se lee por otro lado.
 */
export async function enllacarFull(clau: string, enllac: string): Promise<{ clau: string; full: string }> {
  const id = sheetIdFrom(enllac);
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) {
    throw new ErrorAccionable(
      "Això no sembla l'enllaç d'un full de Google. Copia'l de la barra d'adreces, amb el full obert.",
    );
  }
  if (id === env.google.sheetId) {
    throw new ErrorAccionable("Aquest és el full principal de l'oficina, no el d'un client.");
  }
  if (id === env.google.facturasSheetId) {
    throw new ErrorAccionable("Aquest és el document privat de les factures, no un full de comandes.");
  }

  const fulls = await readFullsClients();
  const client = senseFull(fulls, clau);
  // El segundo del entorno sí se puede: es decir de quién es (ver `origens`).
  const deUnAltre = fulls.find((f) => f !== client && idDe(f.full) === id);
  if (deUnAltre) {
    throw new ErrorAccionable(`Aquest full ja és de ${deUnAltre.client.nombre}.`);
  }

  await comprovarAcces(id);
  await writeFullClient(clau, urlDelFull(id), "");
  return { clau: client.clau, full: urlDelFull(id) };
}

/**
 * ¿La app puede abrir el documento y escribir en él? Escribir se comprueba
 * reponiendo el título del documento por el mismo: necesita ser Editor y no
 * cambia nada, ni siquiera una celda.
 */
async function comprovarAcces(id: string): Promise<void> {
  const compte = env.google.serviceAccountEmail;
  let titol: string;
  try {
    const data = (await sheetsFetch("?fields=properties.title", undefined, id)) as {
      properties?: { title?: string };
    };
    titol = data.properties?.title ?? "";
  } catch (error) {
    const text = String(error);
    if (text.includes("respondió 403")) {
      throw new ErrorAccionable(`L'app no pot obrir aquest full. Comparteix-lo com a Editor amb ${compte}.`);
    }
    if (text.includes("respondió 404") || text.includes("respondió 400")) {
      throw new ErrorAccionable(
        `No hi ha cap full amb aquest enllaç, o no està compartit amb ${compte}.`,
      );
    }
    throw error;
  }
  try {
    await sheetsFetch(
      ":batchUpdate",
      {
        method: "POST",
        body: JSON.stringify({
          requests: [{ updateSpreadsheetProperties: { properties: { title: titol }, fields: "title" } }],
        }),
      },
      id,
    );
  } catch (error) {
    if (String(error).includes("respondió 403")) {
      throw new ErrorAccionable(
        `L'app pot llegir aquest full però no escriure-hi: canvia el permís de ${compte} a Editor.`,
      );
    }
    throw error;
  }
}

/**
 * Le quita el full al cliente. El documento no se toca —ni se borra ni se
 * deja de compartir—: solo deja de ser su bossa. Para volver a ponérselo,
 * se pega el enlace.
 */
export async function treureFull(clau: string): Promise<{ clau: string; full: string }> {
  const client = trobarClient(await readFullsClients(), clau);
  if (!client) throw new ErrorAccionable("Aquest client ja no és al document.");
  if (client.full === "") return { clau: client.clau, full: "" };
  await writeFullClient(clau, "", client.full);
  return { clau: client.clau, full: "" };
}
