/**
 * El registro privado de importes: qué se lee y qué se escribe.
 *
 * Los importes de cada porte NO van en la hoja de repartos. Esa la comparte
 * la empresa —es su hoja de pedidos— y lo que cobra el transportista por
 * cada entrega no es asunto suyo. Viven en la pestaña "Imports" del mismo
 * documento que las facturas, que solo se comparte con la cuenta de
 * servicio.
 *
 * Aquí está la decisión —qué fila se actualiza y cuál se añade— sin nada de
 * red, para poder comprobarla sin Google: ver `scripts/check-importes.mts`.
 * El transporte está en `lib/sheets/imports.ts`.
 *
 * La clave es el número de comanda, que es único e inmutable. Por eso los
 * importes pueden vivir en otro documento sin depender de números de fila
 * que la oficina mueve cuando quiere.
 */

import { parseImporte } from "./factura.ts";
import { text } from "./sheet-cells.ts";

export const TAB_IMPORTS = "Imports";

export const CABECERA_IMPORTS = ["Comanda", "Import", "Full", "Actualitzat"];

/** Un importe a guardar. `null` borra el que hubiera. */
export interface ImporteEntrada {
  orderId: string;
  price: number | null;
  /** El full del que salió, solo para poder leer la pestaña a ojo. */
  sheetTab: string | null;
}

/**
 * Un importe leído de una celda.
 *
 * NO vale `parseNumber`: esa se usa también para las coordenadas, donde un
 * "2.156" es 2,156 grados y no 2.156. En dinero pasa al revés — quien
 * escribe "1.234,50" en la hoja quiere mil doscientos treinta y cuatro con
 * cincuenta— así que el punto se interpreta distinto según qué se esté
 * leyendo, y por eso son dos funciones.
 *
 * Una celda que ya viene como número se coge tal cual: Google la devuelve
 * sin formatear y no hay nada que interpretar.
 */
export function parseImporteCelda(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  // `parseImporte` distingue "vacío" (null) de "no es un número"
  // (undefined); para una celda las dos cosas son lo mismo: no hay importe.
  return parseImporte(String(raw)) ?? null;
}

/**
 * El importe de cada comanda a partir de las filas de la pestaña.
 *
 * Una fila sin importe se ignora en vez de guardarse como cero: "sin
 * importe" y "cero euros" no son lo mismo a la hora de facturar.
 */
export function parseImportes(filas: unknown[][]): Map<string, number> {
  const importes = new Map<string, number>();
  for (const fila of filas) {
    const comanda = text(fila[0]);
    if (comanda === "") continue;
    const importe = parseImporteCelda(fila[1]);
    if (importe === null) continue;
    importes.set(comanda, importe);
  }
  return importes;
}

/**
 * Una fila de la pestaña: comanda, importe, full y cuándo se tocó.
 *
 * Se escribe en crudo (`RAW`), sin dejar que Google interprete nada, y por
 * eso el importe va como NÚMERO y el resto como texto.
 *
 * Interpretando, un full llamado "JUL 26" se guardaba como la fecha 26 de
 * julio —un 46229— y el nombre del mes se perdía. Y el importe escrito
 * "80,00" dependía de la configuración regional de la hoja para acabar
 * siendo un número o un texto. En crudo no hay nada que adivinar: el número
 * es un número y se puede sumar con una fórmula, y el nombre es el nombre.
 */
export type FilaImporte = (string | number)[];

export interface PlanImportes {
  /** Filas que ya existen: número de fila en la hoja y contenido nuevo. */
  actualizar: { fila: number; valores: FilaImporte }[];
  /** Filas que no existían y hay que añadir al final. */
  nuevas: FilaImporte[];
}

/**
 * Qué escribir para guardar un lote de importes.
 *
 * `comandasExistentes` son los números de comanda de la columna A, en orden
 * y empezando por la fila 2 (la 1 es la cabecera).
 *
 * Actualizar en vez de añadir importa: dos filas para la misma comanda
 * dejarían el importe bueno a suerte de cuál se lea primero, y de ahí sale
 * una factura mal.
 */
export function planImportes(
  entradas: ImporteEntrada[],
  comandasExistentes: string[],
  ahora: string,
): PlanImportes {
  /*
    Todas las filas de cada comanda, no solo la primera.

    En la hoja de verdad había 11 comandas repetidas (dos envíos a la vez de
    la misma entrega: ver `flushOutbox`). Antes se actualizaba solo la
    primera y `parseImportes` lee la última, así que corregir el importe de
    una repetida no servía de nada: se escribía arriba y se seguía leyendo
    el de abajo, también en la factura. Ahora se escriben todas igual.
  */
  const filesDe = new Map<string, number[]>();
  comandasExistentes.forEach((comanda, i) => {
    const limpio = text(comanda);
    // +2: la fila 1 es la cabecera y la lista empieza en la 2.
    if (limpio !== "") filesDe.set(limpio, [...(filesDe.get(limpio) ?? []), i + 2]);
  });

  const plan: PlanImportes = { actualizar: [], nuevas: [] };
  /** Dónde ha quedado cada comanda que este mismo lote acaba de añadir. */
  const añadidas = new Map<string, number>();

  for (const entrada of entradas) {
    const valores: FilaImporte = [
      entrada.orderId,
      // Vacío cuando no hay importe: "sin importe" y "cero euros" no son lo
      // mismo a la hora de facturar.
      entrada.price === null ? "" : entrada.price,
      entrada.sheetTab ?? "",
      ahora,
    ];

    const existents = filesDe.get(entrada.orderId);
    if (existents) {
      for (const fila of existents) plan.actualizar.push({ fila, valores });
      continue;
    }

    // La misma comanda dos veces en el mismo lote: la segunda pisa a la
    // primera en vez de añadir una fila más.
    const reciente = añadidas.get(entrada.orderId);
    if (reciente !== undefined) {
      plan.nuevas[reciente] = valores;
      continue;
    }

    añadidas.set(entrada.orderId, plan.nuevas.length);
    plan.nuevas.push(valores);
  }

  return plan;
}
