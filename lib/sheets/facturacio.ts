/**
 * A quién se factura y quién emite: las pestañas "Clients" y "Emissor" del
 * documento privado. Qué es cada columna lo deciden `lib/clients.ts` y
 * `lib/emissor.ts`; aquí solo está el viaje.
 */
import "server-only";
import { CABECERA_CLIENTS, COL_FULL, clientAFila, TAB_CLIENTS, filaAClient, fullsDe, parseClients } from "../clients.ts";
import { type ClienteFacturacion, clauClient } from "../factura.ts";
import { ErrorAccionable } from "../env";
import { text } from "../sheet-cells.ts";
import { CABECERA_EMISSOR, type Emissor, TAB_EMISSOR, emissorAFila, filaAEmissor } from "../emissor.ts";
import { comText } from "../sheet-cells.ts";
import { range, sheetsFetch } from "./api";
import { oblidarBosses } from "./bosses";
import { asegurarTab, docFacturas } from "./document-privat";

/**
 * Los clientes a los que se factura.
 *
 * Una instalación recién puesta en marcha todavía no tiene la pestaña, y eso
 * no es un error: devuelve la lista vacía y quien llama decide con qué se
 * queda. Como en los importes, se pide el rango directamente y el 400 de
 * "esa pestaña no existe" se traduce a "no hay ninguno".
 */
export async function readClients(): Promise<ClienteFacturacion[]> {
  const data = (await sheetsFetch(
    `/values/${encodeURIComponent(range("A2:G", TAB_CLIENTS))}`,
    undefined,
    docFacturas(),
  ).catch((error: unknown) => {
    if (String(error).includes("respondió 400")) return { values: [] };
    throw error;
  })) as { values?: unknown[][] };

  return parseClients(data.values ?? []);
}

/**
 * Guarda la lista entera, tal cual queda.
 *
 * Se reescribe todo el bloque en vez de buscar qué ha cambiado: son cuatro
 * clientes que casi nunca se tocan, y un plan de diferencias como el de los
 * importes sería más código que el problema. Lo que sobra por debajo se
 * borra, que si no un cliente eliminado se quedaría ahí abajo para siempre.
 */
export async function writeClients(clients: ClienteFacturacion[]): Promise<void> {
  await asegurarTab(TAB_CLIENTS, CABECERA_CLIENTS);
  const doc = docFacturas();

  // La columna H no viene de la app: se relee y cada hoja sigue a su cliente.
  const abans = (await sheetsFetch(
    `/values/${encodeURIComponent(range("A2:H", TAB_CLIENTS))}`,
    undefined,
    doc,
  )) as { values?: unknown[][] };
  const fulls = fullsDe(abans.values ?? [], clients);

  if (clients.length > 0) {
    await sheetsFetch(
      `/values/${encodeURIComponent(range(`A2:H${clients.length + 1}`, TAB_CLIENTS))}` +
        `?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        body: JSON.stringify({
          // La H, como texto también: es un enlace, no algo que calcular.
          values: clients.map((client, i) => [...clientAFila(client), comText(fulls[i])]),
        }),
      },
      doc,
    );
  }

  await sheetsFetch(
    `/values/${encodeURIComponent(range(`A${clients.length + 2}:H`, TAB_CLIENTS))}:clear`,
    { method: "POST", body: "{}" },
    doc,
  );
  oblidarBosses();
}

/** Un cliente de la pestaña con su hoja (columna H) y la fila donde está. */
export interface FullDeClient {
  client: ClienteFacturacion;
  /** La clave con la que se le busca: ver `clauClient`. */
  clau: string;
  /** Lo que pone en la H: una URL, un ID o nada. */
  full: string;
  /** La fila de la hoja (la 2 es la primera de clientes). */
  fila: number;
}

/** Los clientes con su columna H, tal como están ahora en el documento. */
export async function readFullsClients(): Promise<FullDeClient[]> {
  const data = (await sheetsFetch(
    `/values/${encodeURIComponent(range("A2:H", TAB_CLIENTS))}`,
    undefined,
    docFacturas(),
  ).catch((error: unknown) => {
    if (String(error).includes("respondió 400")) return { values: [] };
    throw error;
  })) as { values?: unknown[][] };

  const fulls: FullDeClient[] = [];
  (data.values ?? []).forEach((fila, i) => {
    const client = filaAClient(fila);
    if (client) fulls.push({ client, clau: clauClient(client), full: text(fila[COL_FULL]), fila: i + 2 });
  });
  return fulls;
}

/** Busca un cliente por su clave, sin distinguir mayúsculas. */
export function trobarClient(fulls: FullDeClient[], clau: string): FullDeClient | null {
  const buscat = clau.trim().toLowerCase();
  return fulls.find((f) => f.clau.trim().toLowerCase() === buscat) ?? null;
}

/**
 * Escribe la columna H de UN cliente: su hoja, o nada para quitársela.
 *
 * Se relee justo antes y se escribe en la fila donde está ahora, no donde
 * estaba al empezar: mientras se creaba la hoja alguien pudo guardar la
 * lista desde otro móvil y moverlo. `esperat` es lo que tenía que haber en
 * la H para seguir: si ha cambiado, otro se ha adelantado y no se pisa.
 */
export async function writeFullClient(clau: string, full: string, esperat: string): Promise<void> {
  const ara = trobarClient(await readFullsClients(), clau);
  if (!ara) {
    throw new ErrorAccionable(`El client ${clau} ja no és a la llista: potser l'han esborrat des d'un altre mòbil.`);
  }
  if (ara.full !== esperat) {
    throw new ErrorAccionable(
      ara.full === ""
        ? `Al client ${ara.client.nombre} li acaben de treure el full des d'un altre lloc. Torna a obrir la pantalla.`
        : `El client ${ara.client.nombre} ja té un full (l'han posat ara mateix des d'un altre lloc).`,
    );
  }
  await sheetsFetch(
    `/values/${encodeURIComponent(range(`H${ara.fila}`, TAB_CLIENTS))}?valueInputOption=USER_ENTERED`,
    { method: "PUT", body: JSON.stringify({ values: [[comText(full)]] }) },
    docFacturas(),
  );
  oblidarBosses();
}

/**
 * El emisor guardado en el documento.
 *
 * `null` si la pestaña no existe todavía o está sin rellenar: eso no es un
 * error, es una instalación que aún no ha guardado el suyo, y quien llama se
 * queda con el que ya tenga.
 */
export async function readEmissor(): Promise<Emissor | null> {
  const data = (await sheetsFetch(
    `/values/${encodeURIComponent(range("A2:G2", TAB_EMISSOR))}`,
    undefined,
    docFacturas(),
  ).catch((error: unknown) => {
    if (String(error).includes("respondió 400")) return { values: [] };
    throw error;
  })) as { values?: unknown[][] };

  return filaAEmissor(data.values?.[0]);
}

/** Guarda el emisor. Una sola fila: no hay más que uno. */
export async function writeEmissor(emissor: Emissor): Promise<void> {
  await asegurarTab(TAB_EMISSOR, CABECERA_EMISSOR);

  await sheetsFetch(
    `/values/${encodeURIComponent(range("A2:G2", TAB_EMISSOR))}?valueInputOption=USER_ENTERED`,
    { method: "PUT", body: JSON.stringify({ values: [emissorAFila(emissor)] }) },
    docFacturas(),
  );
}
