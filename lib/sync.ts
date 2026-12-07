"use client";

import {
  db,
  saveManifest,
  loadManifest,
  pendingOutbox,
  type OutboxItem,
} from "./db";
import { applyOutbox, seleccionarTanda } from "./outbox.ts";
import type { DeliveryStatus, Manifest } from "./types";
import { normalitzarAvisos, type AvisosComanda, type Pas } from "./avisos";

// Se re-exporta porque el resto de la app la importa desde aquí desde
// siempre; vive en `outbox.ts` para poder probarla sin arrancar Dexie.
export { applyOutbox };

/**
 * Motor de sincronización.
 *
 * Dos direcciones independientes:
 *  - Bajada: el manifiesto del día, del servidor a IndexedDB.
 *  - Subida: la cola de entregas, de IndexedDB al Google Sheet.
 *
 * Siempre se sube antes de bajar, para que el manifiesto que llega ya
 * refleje lo que acabamos de escribir y no "resucite" un pedido entregado.
 */

export class SessionExpiredError extends Error {
  constructor() {
    super("La sesión ha caducado");
    this.name = "SessionExpiredError";
  }
}

/**
 * El servidor dice que Google no da más lecturas este minuto (HTTP 429).
 *
 * Distinto de cualquier otro fallo porque lo que toca es esperar, no
 * insistir: cada reintento gasta de la misma cuota. Ver `ErrorQuotaGoogle`.
 */
export class QuotaGoogleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuotaGoogleError";
  }
}

/**
 * `fetch` lanza un TypeError seco ("Failed to fetch") cuando no hay red, el
 * servidor está caído o hay un portal cautivo de por medio. Ese texto no le
 * dice nada a un transportista, así que se traduce a algo accionable.
 */
async function request(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new Error("Sin conexión. Estás viendo los datos descargados.");
  }
}

/**
 * Cuánto tiempo se sigue confiando en lo que dice el móvil por encima de lo
 * que responde el servidor, para una entrega YA subida.
 *
 * Hace falta porque entre que escribimos en el Google Sheet y que esa
 * escritura se ve al releerlo puede pasar un momento. Sin ese margen, una
 * parada recién entregada reaparecería como pendiente, que es el peor error
 * posible en esta app.
 *
 * Se cuenta desde que se SUBIÓ, no desde que se tecleó, que es justo el
 * hueco a cubrir; y es corto a propósito. Mientras dura, este móvil pisa lo
 * que digan las hojas: con los diez minutos que había antes, corregir un
 * importe a mano en la hoja no se veía en la app hasta pasado ese rato, y
 * parecía que el cambio no se había guardado.
 *
 * En modo demo sobre Vercel una parada puede reaparecer pendiente si la
 * petición siguiente cae en otra instancia. Es la demo: los datos son de
 * mentira y viven en memoria.
 */
const TRUST_LOCAL_MS = 60 * 1000;

/** Entregas que deben imponerse sobre lo que diga el servidor. */
async function locallyAuthoritative(): Promise<OutboxItem[]> {
  const cutoff = Date.now() - TRUST_LOCAL_MS;
  return (await db.outbox.toArray()).filter(
    (item) =>
      item.syncedAt === null || new Date(item.syncedAt).getTime() > cutoff,
  );
}

/**
 * Borra de la cola lo ya confirmado hace tiempo, para que no crezca sin
 * límite en un móvil que lleve meses con la app instalada.
 */
async function pruneOutbox(): Promise<void> {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const stale = (await db.outbox.toArray()).filter(
    (item) =>
      item.syncedAt !== null && new Date(item.recordedAt).getTime() < cutoff,
  );
  if (stale.length > 0) {
    await db.outbox.bulkDelete(stale.map((item) => item.clientId));
  }
}

/**
 * Marca un pedido como entregado o con incidencia.
 *
 * El orden importa: primero se persiste en la cola local y se actualiza la
 * pantalla, y solo después se intenta enviar. Así el botón responde al
 * instante y el registro sobrevive aunque el móvil se apague acto seguido.
 */
export async function recordDelivery(
  orderId: string,
  status: DeliveryStatus,
  note: string | null = null,
  price: number | null = null,
  /**
   * Cuándo se entregó de verdad. Por defecto, ahora.
   *
   * Se puede pasar porque una comanda de un día que ya pasó se cierra días
   * después: la hora que tiene que quedar en la hoja es aquella, no la de
   * cuando uno se acuerda. Es el mismo campo que `applyDeliveries` escribe
   * en la columna de la hora de entrega.
   */
  recordedAt: string = new Date().toISOString(),
): Promise<void> {
  const item: OutboxItem = {
    clientId: crypto.randomUUID(),
    orderId,
    type: "status",
    // El full de AHORA, no el que haya al subir. Ver `sheetTab` en types.ts.
    sheetTab: getSelectedTab(),
    status,
    recordedAt,
    note,
    price,
    syncedAt: null,
    attempts: 0,
    lastError: null,
  };

  await db.transaction("rw", db.outbox, db.manifest, async () => {
    await db.outbox.put(item);

    const stored = await loadManifest();
    if (stored) {
      await db.manifest.put({
        ...stored,
        data: applyOutbox(stored.data, [item]),
      });
    }
  });

  void flushOutbox().catch(() => {});
}

/**
 * Corrige el importe de un pedido, sin tocar nada más.
 *
 * Se puede hacer las veces que haga falta: un importe mal tecleado se
 * arregla escribiendo el bueno encima, y la entrega sigue registrada con su
 * hora original.
 */
export async function recordPrice(
  orderId: string,
  price: number | null,
): Promise<void> {
  const item: OutboxItem = {
    clientId: crypto.randomUUID(),
    orderId,
    type: "price",
    // El full de AHORA, no el que haya al subir. Ver `sheetTab` en types.ts.
    sheetTab: getSelectedTab(),
    price,
    recordedAt: new Date().toISOString(),
    syncedAt: null,
    attempts: 0,
    lastError: null,
  };

  await db.transaction("rw", db.outbox, db.manifest, async () => {
    await db.outbox.put(item);

    const stored = await loadManifest();
    if (stored) {
      await db.manifest.put({
        ...stored,
        data: applyOutbox(stored.data, [item]),
      });
    }
  });

  void flushOutbox().catch(() => {});
}

/**
 * Asigna una fecha a un pedido en el calendario.
 */
export async function recordDateAssignment(
  orderId: string,
  date: string | null,
): Promise<void> {
  const item: OutboxItem = {
    clientId: crypto.randomUUID(),
    orderId,
    type: "date",
    // El full de AHORA, no el que haya al subir. Ver `sheetTab` en types.ts.
    sheetTab: getSelectedTab(),
    date: date,
    recordedAt: new Date().toISOString(),
    syncedAt: null,
    attempts: 0,
    lastError: null,
  };

  await db.transaction("rw", db.outbox, db.manifest, async () => {
    await db.outbox.put(item);

    const stored = await loadManifest();
    if (stored) {
      await db.manifest.put({
        ...stored,
        data: applyOutbox(stored.data, [item]),
      });
    }
  });

  void flushOutbox().catch(() => {});
}

/**
 * Obtiene la pestaña del Sheet actualmente seleccionada.
 * Se guarda en localStorage para persistir entre sesiones.
 */
/**
 * Preferencias que viven en localStorage (pestaña elegida, orden manual).
 *
 * Se exponen como un "store externo" para poder leerlas con
 * `useSyncExternalStore` en vez de copiarlas al estado desde un efecto.
 * localStorage no existe en el servidor, así que durante el render de
 * servidor se devuelve el valor por defecto y React vuelve a preguntar ya en
 * el cliente, sin el render en cascada que provoca un `setState` en un
 * `useEffect`.
 */
const prefListeners = new Set<() => void>();

export function subscribeLocalPrefs(listener: () => void): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

function emitLocalPrefs(): void {
  for (const listener of prefListeners) listener();
}

export function getSelectedTab(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("selectedSheetTab");
}

/**
 * Guarda la pestaña seleccionada.
 */
export function setSelectedTab(tab: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("selectedSheetTab", tab);
  emitLocalPrefs();
}

const CUSTOM_ORDER_KEY = "customStopOrder";

/**
 * Recupera el orden personalizado que el transportista ha definido
 * arrastrando las tarjetas con el dedo.
 */
/**
 * Referencia estable para "no hay orden guardado".
 *
 * `useSyncExternalStore` compara los snapshots por identidad: devolver un
 * array nuevo en cada llamada lo haría renderizar sin parar.
 */
const SIN_ORDEN: readonly string[] = [];

let ordenCache: { raw: string | null; valor: readonly string[] } = {
  raw: null,
  valor: SIN_ORDEN,
};

export function getCustomOrder(): readonly string[] {
  if (typeof window === "undefined") return SIN_ORDEN;

  const raw = localStorage.getItem(CUSTOM_ORDER_KEY);
  if (raw === ordenCache.raw) return ordenCache.valor;

  let valor: readonly string[] = SIN_ORDEN;
  try {
    if (raw) valor = JSON.parse(raw) as string[];
  } catch {
    valor = SIN_ORDEN;
  }
  ordenCache = { raw, valor };
  return valor;
}

/** Snapshot para el render de servidor: siempre la misma referencia. */
export function getCustomOrderServer(): readonly string[] {
  return SIN_ORDEN;
}

/**
 * Guarda el orden personalizado (array de IDs de pedido).
 */
export function setCustomOrder(orderIds: string[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(CUSTOM_ORDER_KEY, JSON.stringify(orderIds));
  emitLocalPrefs();
}

const AVISOS_KEY = "avisosClient";
const SIN_AVISOS: Readonly<Record<string, AvisosComanda>> = {};
let avisosCache: { raw: string | null; valor: Readonly<Record<string, AvisosComanda>> } = {
  raw: null,
  valor: SIN_AVISOS,
};

/**
 * A qué hora se avisó cada paso de cada comanda, por su id.
 *
 * ponytail: solo en este móvil, que es el de empresa y el único que avisa.
 * Si la oficina tiene que verlo, pasarlo a una columna de la hoja por la
 * cola, como el importe.
 */
export function getAvisos(): Readonly<Record<string, AvisosComanda>> {
  if (typeof window === "undefined") return SIN_AVISOS;

  const raw = localStorage.getItem(AVISOS_KEY);
  if (raw === avisosCache.raw) return avisosCache.valor;

  let valor = SIN_AVISOS;
  try {
    if (raw) valor = normalitzarAvisos(JSON.parse(raw));
  } catch {
    valor = SIN_AVISOS;
  }
  avisosCache = { raw, valor };
  return valor;
}

export function getAvisosServer(): Readonly<Record<string, AvisosComanda>> {
  return SIN_AVISOS;
}

/**
 * Apunta un aviso: en el móvil, para la línea "Avisat" de la tarjeta, y en
 * la cola, para la pestaña "Avisos" del documento privado.
 *
 * Sin parchear el manifiesto, al contrario que las otras: un aviso no cambia
 * nada de la parada.
 */
export async function setAvis(orderId: string, pas: Pas, text: string): Promise<void> {
  if (typeof window === "undefined") return;
  const at = new Date().toISOString();
  const totes = getAvisos();
  localStorage.setItem(
    AVISOS_KEY,
    JSON.stringify({ ...totes, [orderId]: { ...totes[orderId], [pas]: at } }),
  );
  emitLocalPrefs();

  await db.outbox.put({
    clientId: crypto.randomUUID(),
    orderId,
    type: "avis",
    // El full de AHORA, no el que haya al subir. Ver `sheetTab` en types.ts.
    sheetTab: getSelectedTab(),
    pas,
    note: text,
    recordedAt: at,
    syncedAt: null,
    attempts: 0,
    lastError: null,
  });
  void flushOutbox().catch(() => {});
}

/**
 * Aplica el orden personalizado a una lista de stops.
 * Los IDs conocidos mantienen su posición; los nuevos se añaden al final.
 */
export function applyCustomOrder<T extends { id: string }>(
  items: T[],
  savedOrder: readonly string[],
): T[] {
  if (savedOrder.length === 0) return items;

  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered: T[] = [];
  const used = new Set<string>();

  // Primero los que están en el orden guardado
  for (const id of savedOrder) {
    const item = byId.get(id);
    if (item) {
      ordered.push(item);
      used.add(id);
    }
  }

  // Después los nuevos que no estaban en el orden guardado
  for (const item of items) {
    if (!used.has(item.id)) {
      ordered.push(item);
    }
  }

  return ordered;
}

/** Lo que ha pasado al subir una tanda de la cola. */
export interface ResultadoEnvio {
  /** Cuántos registros ha escrito el servidor. */
  subidas: number;
  /**
   * Comandas que el servidor no ha encontrado en la hoja.
   *
   * Se cierran igual —reintentar no las va a devolver—, pero hay que
   * contarlas: antes se marcaban como subidas sin más y la barra decía "Al
   * día" con una entrega que no se había escrito en ninguna parte.
   */
  perdidas: string[];
}

/**
 * La subida que está en marcha, si hay una, y si hay que repetirla al acabar.
 *
 * `flushOutbox` se llama desde muchos sitios: al marcar una entrega, cada
 * sincronización, al volver la cobertura, al pulsar Actualizar. Sin esto dos
 * a la vez mandaban los mismos registros dos veces; el estado da igual
 * (se escribe lo mismo), pero los importes se añadían dos veces a la hoja
 * privada. En la de verdad había 11 comandas así, todas con la misma hora.
 */
let pujantCua: Promise<ResultadoEnvio> | null = null;
let tornarAPujar = false;

/**
 * Sube la cola. Si ya se está subiendo, no manda nada otra vez: espera a esa
 * subida y, como pueden haber llegado registros nuevos mientras, vuelve a
 * mirar la cola en cuanto acaba.
 */
export function flushOutbox(): Promise<ResultadoEnvio> {
  if (pujantCua) {
    tornarAPujar = true;
    return pujantCua;
  }
  pujantCua = (async () => {
    let resultat: ResultadoEnvio;
    do {
      tornarAPujar = false;
      resultat = await pujarTanda();
    } while (tornarAPujar);
    return resultat;
  })().finally(() => {
    pujantCua = null;
  });
  return pujantCua;
}

async function pujarTanda(): Promise<ResultadoEnvio> {
  const todos = await pendingOutbox();
  if (todos.length === 0) return { subidas: 0, perdidas: [] };
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { subidas: 0, perdidas: [] };
  }

  // Una tanda es de un solo full, y los más antiguos primero. El porqué,
  // en `seleccionarTanda`.
  const { sheetTab, items: pending, quedan } = seleccionarTanda(todos, getSelectedTab());

  const response = await request("/api/deliveries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      // El registro entero menos lo que solo importa aquí dentro (si ya se
      // subió, cuántos intentos lleva, el último error, y el full, que va
      // una sola vez para toda la tanda). Enumerar campo a campo dejó el
      // importe sin subir: se tecleaba, se veía en pantalla y no llegaba a
      // ninguna hoja, porque nadie se acordó de añadirlo a esta lista al
      // crear la columna de precios.
      records: pending.map(
        ({
          syncedAt: _syncedAt,
          attempts: _attempts,
          lastError: _lastError,
          sheetTab: _sheetTab,
          ...record
        }) => ({
          ...record,
          // Los registros que quedaran en la cola de una versión anterior no
          // llevan tipo.
          type: record.type || "status",
        }),
      ),
      ...(sheetTab ? { sheetTab } : {}),
    }),
  });

  if (response.status === 401) throw new SessionExpiredError();

  if (!response.ok) {
    // Cuando el servidor sabe qué pasa, lo dice —una variable de entorno sin
    // poner, típicamente—. Enseñar eso en vez de "respondió 500" es lo que
    // distingue "esto se arregla en Vercel en dos minutos" de ir a leer los
    // logs con el móvil en la mano, en mitad del reparto.
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      invalids?: { clientId?: string; motiu: string }[];
    };
    const message = body.error ?? `El servidor respondió ${response.status}`;

    /*
      Los que el servidor señala como inválidos se cierran aquí también.

      Pasa cuando TODA la tanda es inasumible: entonces contesta 400 en vez
      de escribir nada. Sin esto volvían a la cola, se reintentaban en cada
      sincronización y el móvil no volvía a escribir en la hoja nunca más.
      Un 400 no se arregla insistiendo.
    */
    const tancats = new Set(
      (body.invalids ?? []).map((i) => i.clientId).filter((id): id is string => !!id),
    );
    const motius = new Map((body.invalids ?? []).map((i) => [i.clientId, i.motiu]));
    const ara = new Date().toISOString();

    await db.transaction("rw", db.outbox, async () => {
      for (const item of pending) {
        if (tancats.has(item.clientId)) {
          await db.outbox.update(item.clientId, {
            syncedAt: ara,
            lastError: `El servidor no ha acceptat el registre: ${motius.get(item.clientId)}`,
          });
          continue;
        }
        await db.outbox.update(item.clientId, {
          attempts: item.attempts + 1,
          lastError: message,
        });
      }
    });
    throw new Error(message);
  }

  const result = (await response.json()) as {
    applied: string[];
    notFound: string[];
    /** Los que el servidor no puede aceptar nunca. Ver /api/deliveries. */
    invalids?: { clientId?: string; orderId?: string; motiu: string }[];
  };

  const now = new Date().toISOString();
  const resolved = new Set([...result.applied, ...result.notFound]);
  const perdidas = new Set<string>();
  /*
    Un registro que el servidor rechaza por inválido se cierra, no se
    reintenta. Reintentarlo es volver a recibir el mismo "no" cada vez, y
    mientras tanto tapona la cola entera: el móvil se queda sin poder
    escribir en la hoja aunque todo lo demás esté bien.
  */
  const rebutjats = new Map<string, string>();
  for (const invalid of result.invalids ?? []) {
    if (invalid.clientId) rebutjats.set(invalid.clientId, invalid.motiu);
    if (invalid.orderId) perdidas.add(invalid.orderId);
  }

  await db.transaction("rw", db.outbox, async () => {
    for (const item of pending) {
      const motiu = rebutjats.get(item.clientId);
      if (motiu !== undefined) {
        await db.outbox.update(item.clientId, {
          syncedAt: now,
          lastError: `El servidor no ha acceptat el registre: ${motiu}`,
        });
        continue;
      }
      if (!resolved.has(item.orderId)) continue;
      const noEsta = result.notFound.includes(item.orderId);
      if (noEsta) perdidas.add(item.orderId);
      // Los `notFound` también se cierran: el pedido ya no está en el Sheet,
      // reintentar eternamente no lo va a devolver.
      await db.outbox.update(item.clientId, {
        syncedAt: now,
        lastError: noEsta
          ? `No está en el full ${sheetTab ?? "de la hoja"}: no se ha podido guardar`
          : null,
      });
    }
  });

  /*
    Si quedan más en la cola, se sigue en cuanto acabe esta tanda. Sin esto,
    una cola de doscientos registros subía cien y se quedaba esperando al
    siguiente arranque para los otros cien. Y ahora además hay tandas de
    otros fulls esperando su turno.
  */
  if (quedan > 0) {
    void flushOutbox().catch(() => {});
  }

  return { subidas: result.applied.length, perdidas: [...perdidas] };
}

/**
 * Descarga el manifiesto del día y lo guarda en IndexedDB.
 *
 * @param sheetTab - Pestaña del Sheet a leer. Si se pasa, se añade como
 *   parámetro al endpoint. Si no, el servidor usa la de env.
 */
/**
 * Para que una respuesta vieja no pise a una nueva.
 *
 * Cada vez que se pide el manifiesto se numera la petición; solo se guarda
 * si nadie ha guardado ya una más nueva. Ver `refreshManifest`.
 */
let ultimaPeticio = 0;
let ultimaDesada = 0;

export async function refreshManifest(sheetTab?: string): Promise<void> {
  const tab = sheetTab ?? getSelectedTab();
  const meva = ++ultimaPeticio;
  const url = tab
    ? `/api/manifest?tab=${encodeURIComponent(tab)}`
    : "/api/manifest";

  const response = await request(url, { cache: "no-store" });

  if (response.status === 401) throw new SessionExpiredError();
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    // Se propaga el error pero NO se toca el manifiesto guardado: es
    // preferible una ruta de hace dos horas que una pantalla en blanco.
    const missatge = body.error ?? `El servidor respondió ${response.status}`;
    if (response.status === 429) throw new QuotaGoogleError(missatge);
    throw new Error(missatge);
  }

  const manifest = (await response.json()) as Manifest;
  /*
    Cambiar de mes a medio camino.

    Pulsando NOV 26 y enseguida DIC 26, si Google tardaba más con noviembre,
    su respuesta llegaba la última y se guardaba encima: la pantalla decía
    "DIC 26" y enseñaba las comandas de noviembre. Lo mismo con el refresco
    de cada 20 segundos si se cambiaba de mes justo entonces. Ahora una
    respuesta solo se guarda si es del mes que está elegido AHORA y si no se
    ha guardado ya otra pedida después.
  */
  if ((getSelectedTab() ?? null) !== (tab ?? null)) return;
  if (meva < ultimaDesada) return;
  ultimaDesada = meva;
  await saveManifest(applyOutbox(manifest, await locallyAuthoritative()));
  await pruneOutbox();
}

export interface SyncOutcome {
  uploaded: number;
  refreshed: boolean;
  error: string | null;
  /** Google ha dicho que basta por este minuto. Ver `QuotaGoogleError`. */
  quota?: boolean;
}

/**
 * Ciclo completo: sube lo pendiente y baja el manifiesto actualizado.
 *
 * Nunca lanza: devuelve el resultado para que la interfaz pueda mostrar un
 * aviso discreto sin romper la pantalla. La única excepción que sí se
 * propaga es la sesión caducada, porque requiere que el usuario actúe.
 *
 * @param sheetTab - Pestaña del Sheet. Se pasa a refreshManifest.
 */
export async function syncNow(sheetTab?: string): Promise<SyncOutcome> {
  let uploaded = 0;
  let error: string | null = null;

  try {
    const envio = await flushOutbox();
    uploaded = envio.subidas;
    if (envio.perdidas.length > 0) {
      /*
        Que una comanda ya no esté en la hoja no es un error de red, así que
        no lanza; pero callarlo es peor. Antes se marcaba como subida y la
        barra decía "Al día" con una entrega que no se había escrito en
        ningún sitio.
      */
      const cuantas = envio.perdidas.length;
      error =
        `${cuantas} ${cuantas === 1 ? "entrega no se ha guardado" : "entregas no se han guardado"}: ` +
        `${envio.perdidas.join(", ")} ya no ${cuantas === 1 ? "está" : "están"} en el full.`;
    }
  } catch (e) {
    if (e instanceof SessionExpiredError) throw e;
    error = e instanceof Error ? e.message : "Error subiendo entregas";
  }

  try {
    await refreshManifest(sheetTab);
    return { uploaded, refreshed: true, error };
  } catch (e) {
    if (e instanceof SessionExpiredError) throw e;
    return {
      uploaded,
      refreshed: false,
      error: error ?? (e instanceof Error ? e.message : "Error de sincronización"),
      quota: e instanceof QuotaGoogleError,
    };
  }
}
