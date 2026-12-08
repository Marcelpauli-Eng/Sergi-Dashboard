/**
 * Cómo se lee y se escribe UNA celda del Google Sheet.
 *
 * Aparte de `lib/sheets/` porque aquello habla con Google —y arrastra
 * `server-only`, que fuera de un componente de servidor revienta al
 * importarlo— y esto es interpretación de texto y nada más. Separarlo
 * permite comprobarlo sin red y sin servidor: ver `scripts/check-cells.mts`.
 *
 * Es donde se decide si una fila se lee bien o se lee mal, así que cada
 * variante que acepta está aquí escrita a propósito: la oficina rellena la
 * hoja a mano y escribe "Entregat", "ENTREGADO", "x" o "Sí" según el día.
 */

import type { ColumnKey } from "./sheet-schema.ts";
import type { DeliveryStatus } from "./types.ts";

/** Índice de columna (0-based) a letra de columna: 0 → A, 26 → AA. */
export function columnLetter(index: number): string {
  let letter = "";
  let n = index;
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

/** El contenido de una celda como texto limpio. */
export function text(raw: unknown): string {
  return String(raw ?? "").trim();
}

/**
 * Texto de celda listo para comparar: sin espacios, sin acentos y en
 * minúsculas. Lo que hace que "Incidència" y "INCIDENCIA" sean lo mismo.
 */
function clave(raw: unknown): string {
  return text(raw)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // diacríticos
    .toLowerCase();
}

/**
 * Un número de celda. Acepta la coma decimal, que es como escribe la
 * oficina, y devuelve `null` para lo que no sea un número.
 */
export function parseNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const value = typeof raw === "number" ? raw : Number(String(raw).replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

/** Sin prioridad: al final de la ruta, pero antes de desbordar el número. */
export const NO_PRIORITY = Number.MAX_SAFE_INTEGER;

/**
 * Prioridad como número, donde menor = antes.
 *
 * La hoja la escribe como texto ("Urgent", "Normal") tanto como en número,
 * así que se traduce. Se dejan huecos entre los valores para poder
 * intercalar niveles nuevos sin renumerar.
 */
export function parsePriority(raw: unknown): number {
  const numeric = parseNumber(raw);
  if (numeric !== null) return numeric;

  const k = clave(raw);
  if (k === "") return NO_PRIORITY;
  if (["urgent", "urgente", "alta", "alt", "prioritario", "alta prioridad"].includes(k)) {
    return 10;
  }
  if (["normal", "media", "mitja", "estandar", "standard"].includes(k)) return 20;
  if (["baja", "baixa", "baix", "bajo"].includes(k)) return 30;

  // Un texto que no reconocemos no debe colarse por delante de nada.
  return NO_PRIORITY;
}

/** Valores de la celda de estado que significan "entregado". */
const ENTREGADO = ["entregado", "entregada", "entregat", "si", "ok", "x", "true", "1"];

/** Los que significan que algo ha ido mal. */
const INCIDENCIA = [
  "incidencia",
  "ausente",
  "rechazado",
  "rebutjat",
  "no entregado",
  "no entregat",
  "ko",
];

/** Los que significan que el reparto está empezado pero sin cerrar. */
const EN_CURSO = ["en curs", "en curso", "en camino", "en ruta"];

/**
 * El estado de la entrega: los tres valores que la app sabe escribir.
 *
 * Una celda vacía es un pedido pendiente, y cualquier cosa que no
 * reconozcamos también: es preferible que una parada salga en la ruta de más
 * a que desaparezca sin que nadie se entere.
 */
export function parseStatus(raw: unknown): DeliveryStatus {
  const k = clave(raw);
  if (k === "") return "pendiente";
  if (ENTREGADO.includes(k)) return "entregado";
  if (INCIDENCIA.includes(k)) return "incidencia";
  return "pendiente";
}

/**
 * La categoría con la que la pantalla reparte los pedidos.
 *
 * Es más fina que `parseStatus`: distingue el reparto ya empezado
 * ("en curs"), que para el Sheet sigue siendo un pendiente porque no hay
 * nada que escribir todavía.
 */
export function parseStatusCategory(
  raw: unknown,
): "pendent" | "en_curs" | "entregat" | "incidencia" {
  const k = clave(raw);
  if (k === "") return "pendent";
  if (ENTREGADO.includes(k)) return "entregat";
  if (INCIDENCIA.includes(k)) return "incidencia";
  if (EN_CURSO.includes(k)) return "en_curs";
  return "pendent";
}

/**
 * Lo que dice la celda `_precisio`: hasta dónde afinó la búsqueda del sitio.
 *
 * La escribe la app, así que solo puede traer uno de cuatro valores. Lo que
 * no sea uno de ellos —una celda tocada a mano, o de una versión anterior—
 * se lee como "no lo sabemos", que hace que se vuelva a buscar.
 */
export function parseGeoLevel(
  raw: unknown,
): "portal" | "negoci" | "carrer" | "poble" | null {
  const k = clave(raw);
  return k === "portal" || k === "negoci" || k === "carrer" || k === "poble"
    ? k
    : null;
}

/**
 * La fila que se añade al crear una comanda a mano.
 *
 * Cada dato va a la columna que le toca según la cabecera de ESA pestaña, no
 * en un orden fijo: en la hoja real el nº de comanda es la G y el cliente la
 * B, y en otra hoja serían otras. Por eso se construye por posición.
 *
 * Los huecos entre columnas tienen que salir como celda vacía y no como
 * agujero: `append` cuenta posiciones, y un hueco correría todo lo de la
 * derecha una columna a la izquierda —el teléfono acabaría en la columna del
 * estado de la entrega—.
 *
 * Los números van como número, no como texto: la fila se escribe como si se
 * tecleara, y en una hoja en castellano "41.38506" no es 41,38506 sino
 * 4.138.506 (el punto es el de los miles). Un número de verdad no se
 * interpreta y llega igual en cualquier idioma.
 */
export function filaNovaComanda(
  valores: Partial<Record<ColumnKey, string | number>>,
  headerMap: Partial<Record<ColumnKey, number>>,
): (string | number)[] {
  const fila: (string | number)[] = [];

  for (const [columna, valor] of Object.entries(valores) as [ColumnKey, string | number][]) {
    const i = headerMap[columna];
    if (i === undefined) continue;
    if (typeof valor === "number") {
      if (Number.isFinite(valor)) fila[i] = valor;
      continue;
    }
    if (valor.trim() === "") continue;
    fila[i] = valor.trim();
  }

  return Array.from(fila, (celda) => celda ?? "");
}
