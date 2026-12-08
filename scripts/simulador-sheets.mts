/**
 * Un Google Sheets de mentira, en memoria, para probar el código del servidor
 * (lib/sheets) sin tocar ninguna hoja de verdad.
 *
 * Imita lo que la app usa de la API y lo que la oficina tiene en sus hojas.
 * Cada regla lleva cuánto se sabe de ella:
 *
 *   [doc]       así lo dice la documentación de la API de Google.
 *   [visto]     así sale en la hoja de verdad (capturas, lecturas).
 *   [suposició] así lo creo; solo se confirma contra Google de verdad.
 *
 * Valores
 * - [doc] Leer un rango devuelve las filas vacías de DELANTE como `[]` y
 *   quita las de detrás. Con UNFORMATTED_VALUE, números y fechas como número
 *   (la fecha, en días desde 1899-12-30); sin él, como se ven.
 * - [doc] USER_ENTERED interpreta lo que se manda como si se tecleara: una
 *   fecha se guarda como fecha (y la celda coge formato de fecha), un número
 *   como número, y "'" delante lo deja en texto. RAW lo guarda tal cual.
 * - [visto] La hoja está en castellano/catalán: "01/12/2026" es 1 de
 *   diciembre, la coma es el decimal y el punto el separador de miles.
 * - [visto] Con el punto, Google no pide grupos de tres: "41.3850639" se
 *   guarda como 413850639 y "41.385" como 41385. Si cabe como fecha, fecha:
 *   "1.5" es el 1 de mayo y "2.1734" febrero de 1734. Con dos cifras detrás
 *   que no son fecha ("41.38", "2.17") se queda en texto. Un número que se
 *   manda como número no se interpreta.
 *
 * Formato, desplegables y tablas
 * - [doc] Duplicar una pestaña se lleva valores, formato, desplegables y
 *   tablas. Dos tablas no pueden llamarse igual: la copia se renombra.
 * - [doc] `values:clear` y `updateCells` con `fields: "userEnteredValue"`
 *   vacían los valores y dejan el formato y los desplegables.
 * - [doc] Borrar filas sube lo de debajo con su formato; una tabla debajo
 *   sube entera.
 * - [visto] DIC 26 es una tabla: títulos en la fila 2, columnas con tipo
 *   (Data es fecha, "d/mm/yyyy"), colores propios y filas vacías al final.
 * - [suposició] Escribir en una columna de tabla un valor que no es de su
 *   tipo (texto en una fecha, algo que no está en el desplegable) no da
 *   error: Google lo guarda y lo marca. Aquí se apunta en `avisos`.
 * - [visto] La fila que inserta `append` con INSERT_ROWS copia el formato
 *   de la de ENCIMA (debajo de los títulos, ninguno de fecha) y alarga la
 *   tabla, también si cae justo debajo de su última fila.
 * - [visto] En esa fila insertada, la fecha de una columna de fecha de la
 *   tabla NO coge formato sola: se ve 46363. Escrita sobre una fila que ya
 *   estaba, sí lo coge (d/MM/yyyy).
 * - [visto] Lo que se ve de una fecha depende del formato de la celda, no
 *   del tipo de la columna de la tabla.
 * - [suposició] Una fila insertada con insertDimension justo debajo de una
 *   tabla no la alarga.
 * - [visto] Borrar TODAS las filas de datos de una tabla no da error: se
 *   queda en solo los títulos. Escribir después justo debajo, sin insertar,
 *   no la alarga: la fila queda fuera, sin desplegables.
 * - [visto] Lo que convierte USER_ENTERED, con los códigos raros que
 *   aparecen en las hojas: ver `interpretar`.
 * - [suposició] Borrar la fila de títulos de una tabla es un error.
 */

export interface Format {
  /** Color de fondo, "#rrggbb". */
  fons?: string;
  negreta?: boolean;
  /** Formato de número (fecha, miles, €…), si lo tiene. */
  numero?: FormatNumero;
}

/**
 * Cómo se ve un número. Los de fecha ("DATA", "DATA_HORA") los pone la
 * plantilla o la propia escritura; el resto, solo la escritura: es lo que
 * Google deduce de lo que se teclea ("3€" se ve con €, "1.5" como "1.5").
 */
export type FormatNumero =
  | "DATA"
  | "DATA_HORA"
  | `DIA_MES${"/" | "-" | "."}`
  | "ISO"
  | "MILERS"
  | "PERCENT"
  | "EUR"
  | "HORA";

export type TipusColumna = "TEXT" | "DATA" | "NUMERO" | "DESPLEGABLE";

export interface Taula {
  nom: string;
  /** Fila de los títulos (desde 0). */
  fila: number;
  /** Primera fila que ya NO es de la tabla. */
  fi: number;
  /** Primera columna (desde 0). */
  col: number;
  /** Tipo de cada columna, desde `col`. */
  columnes: { tipus: TipusColumna; opcions?: string[] }[];
  colors: { capcalera: string; bandes: [string, string] };
}

export interface Avis {
  pestanya: string;
  cela: string;
  valor: unknown;
  motiu: string;
}

export interface Pestanya {
  sheetId: number;
  title: string;
  index: number;
  files: unknown[][];
  congelades: number;
  /** Formato de cada celda, en paralelo a `files`. */
  formats: (Format | undefined)[][];
  /** Opciones del desplegable de cada celda, en paralelo a `files`. */
  desplegables: (string[] | undefined)[][];
  taules: Taula[];
  /** Columnas de la cuadrícula. Sin poner, las 26 (A-Z) de una pestaña nueva. */
  columnes?: number;
}

/**
 * Una petición de `:batchUpdate` tal cual la manda la app. Sin tipar: es el
 * JSON de Google, y el simulador solo mira las claves que conoce.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Peticio = Record<string, any>;

export interface Crida {
  metode: string;
  ruta: string;
}

const API = "https://sheets.googleapis.com/v4/spreadsheets/";
const DRIVE = "https://www.googleapis.com/drive/v3/files";
const EPOCA = Date.UTC(1899, 11, 30);

function lletresAIndex(lletres: string): number {
  let n = 0;
  for (const c of lletres.toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function indexALletres(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function buida(v: unknown): boolean {
  return v === undefined || v === null || v === "";
}

/** Una fecha (y hora) como la guarda Sheets: días desde 1899-12-30. */
export function serial(any: number, mes: number, dia: number, h = 0, m = 0): number {
  return (Date.UTC(any, mes - 1, dia) - EPOCA) / 86_400_000 + (h * 60 + m) / 1440;
}

function dataDeSerial(n: number, ambHora: boolean): string {
  const d = new Date(EPOCA + Math.floor(n) * 86_400_000);
  const dia = `${d.getUTCDate()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
  if (!ambHora) return dia;
  const min = Math.round((n - Math.floor(n)) * 1440);
  return `${dia} ${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
}

/** Los errores de Google, que se leen como su texto. */
const ERRORS = ["#ERROR!", "#N/A", "#REF!", "#VALUE!", "#DIV/0!", "#NAME?", "#NUM!", "#NULL!"];

/** Una fórmula: solo se sabe calcular la aritmética; lo demás es un error. */
function formula(expr: string): unknown {
  if (!/^[\d\s+\-*/().,]+$/.test(expr)) return "#ERROR!";
  try {
    const n = Function(`"use strict"; return (${expr.replace(/,/g, ".")});`)() as unknown;
    return typeof n === "number" && Number.isFinite(n) ? n : "#ERROR!";
  } catch {
    return "#ERROR!";
  }
}

const esDia = (d: number, m: number) => d >= 1 && d <= 31 && m >= 1 && m <= 12;

/**
 * Lo que haría Google con un texto tecleado, en una hoja en castellano.
 *
 * [visto] Todo esto, en una copia de la hoja de verdad (DIC 26 de
 * Bricomuebles, a USER_ENTERED, leído con y sin formato):
 *
 *   "00123" → 123             "0034690141713" → 34690141713
 *   "12,5" → 12,5             "1308.008928" → 1.308.008.928
 *   "1/2", "1-2", "1.5" → fecha de este año, vista igual que se escribió
 *   "2026-12-09" → fecha, vista "2026-12-09"
 *   "=1+1" → 2 (fórmula)      "=)" → #ERROR!
 *   "+34690141713" → 34690141713 (fórmula)
 *   "+34 600 000 000", "+ info al 600" → #ERROR!
 *   "-5" → -5   pero "- portar carretó", "-fràgil", "--" → texto
 *   "(1)" → -1  "1e5" → 100000  "50%" → 0,5  "3€" → 3 (vista "3€")
 *   "1:30" → 0,0625 (vista "1:30")  "TRUE" → verdadero  "VERDADERO" → texto
 *   "#N/A" → el error #N/A
 *   "12345678901234567890" → texto (demasiadas cifras)
 *   "12/13", "C26-01/2", "1/2 palet", "A;B", "C1, C2" → texto
 *   "'00123" → "00123" y "''doble" → "'doble": el apóstrofo no se guarda.
 */
function interpretar(v: unknown): { valor: unknown; format?: FormatNumero } {
  if (typeof v !== "string") return { valor: v };
  if (v.startsWith("'")) return { valor: v.slice(1) };
  if (v.startsWith("=")) return { valor: formula(v.slice(1)) };
  if (v.startsWith("+")) return { valor: /^\+\d+(,\d+)?$/.test(v) ? Number(v.slice(1).replace(",", ".")) : "#ERROR!" };
  if (ERRORS.includes(v)) return { valor: v };
  if (/^(true|false)$/i.test(v)) return { valor: v.toLowerCase() === "true" };

  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return { valor: serial(+iso[1], +iso[2], +iso[3]), format: "ISO" };
  const es = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (es) {
    const any = es[3].length === 2 ? 2000 + Number(es[3]) : Number(es[3]);
    const ambHora = es[4] !== undefined;
    return {
      valor: serial(any, +es[2], +es[1], ambHora ? +es[4] : 0, ambHora ? +es[5] : 0),
      format: ambHora ? "DATA_HORA" : "DATA",
    };
  }
  // Demasiadas cifras para un número: se queda en texto.
  if (/^-?\d{16,}$/.test(v)) return { valor: v };
  if (/^-?\d+(,\d+)?$/.test(v)) return { valor: Number(v.replace(",", ".")) };
  const neg = v.match(/^\((\d+(?:,\d+)?)\)$/);
  if (neg) return { valor: -Number(neg[1].replace(",", ".")) };
  if (/^\d+(,\d+)?[eE][+-]?\d+$/.test(v)) return { valor: Number(v.replace(",", ".")) };
  const pct = v.match(/^(-?\d+(?:,\d+)?)%$/);
  if (pct) return { valor: Number(pct[1].replace(",", ".")) / 100, format: "PERCENT" };
  const eur = v.match(/^(-?\d+(?:,\d+)?)\s?€$/);
  if (eur) return { valor: Number(eur[1].replace(",", ".")), format: "EUR" };
  const hora = v.match(/^(\d{1,2}):(\d{2})$/);
  if (hora && +hora[1] < 24 && +hora[2] < 60) return { valor: (+hora[1] * 60 + +hora[2]) / 1440, format: "HORA" };
  // "1/2", "1-2", "1.5": día y mes de este año. "2.1734": mes y año.
  const dm = v.match(/^(\d{1,2})([/.-])(\d{1,2})$/);
  if (dm && esDia(+dm[1], +dm[3])) {
    return {
      valor: serial(new Date().getFullYear(), +dm[3], +dm[1]),
      format: `DIA_MES${dm[2] as "/" | "-" | "."}`,
    };
  }
  const my = v.match(/^(\d{1,2})\.(\d{4})$/);
  if (my && +my[1] >= 1 && +my[1] <= 12) return { valor: serial(+my[2], +my[1], 1), format: "DATA" };
  // El punto, de miles, aunque los grupos no sean de tres.
  if (/^-?\d+(\.\d{3,})+(,\d+)?$/.test(v)) {
    return { valor: Number(v.replace(/\./g, "").replace(",", ".")), format: "MILERS" };
  }
  return { valor: v };
}

export class SimuladorSheets {
  docs = new Map<string, Pestanya[]>();
  crides: Crida[] = [];
  /** Lo que Google guardaría pero marcaría mal. Ver la cabecera. */
  avisos: Avis[] = [];
  private seguentId = 1000;
  /** Cuántas respuestas 429 dar antes de contestar bien. */
  quota429 = 0;
  /**
   * Para provocar un fallo: si devuelve `true` para una llamada, Google
   * contesta 503.
   */
  fallarSi: ((metode: string, ruta: string) => boolean) | null = null;

  /**
   * Drive, para crear documentos nuevos y compartirlos. Las respuestas de
   * error copian las de Google [doc][visto en foros]: la API sin activar da
   * 403 con "accessNotConfigured" y "SERVICE_DISABLED" y el enlace para
   * activarla; una cuenta sin espacio, 403 "storageQuotaExceeded".
   * [suposició] Con `drive.file` la app solo ve lo que ha creado ella:
   * compartir o borrar otro documento da 404.
   */
  drive = {
    /** Cómo contesta al crear: bien, sin API de Drive, o sin espacio. */
    fallada: null as null | "desactivada" | "quota" | "abast",
    /** Correos con los que Google no deja compartir. */
    correusDolents: new Set<string>(),
    /** Si se pone, borrar falla (503). */
    noEsborra: false,
    /** Si se pone, mandar a la papelera también falla. */
    noLlenca: false,
    /** Carpetas que existen (para `parents`). */
    carpetes: new Set<string>(),
    /** Lo creado por la app: id → nombre, carpeta y con quién se ha compartido. */
    fitxers: new Map<string, { nom: string; carpeta: string | null; permisos: { rol: string; correu: string }[] }>(),
    /** Cuántos se han creado en total, borrados incluidos. */
    creats: 0,
  };

  /** Documentos donde la cuenta de servicio solo puede leer, o ni eso. */
  acces = new Map<string, "lector" | "cap">();

  /** El título de cada documento (el que sale en Drive). */
  titols = new Map<string, string>();

  private nova(title: string, index: number, files: unknown[][] = []): Pestanya {
    return {
      sheetId: this.seguentId++,
      title,
      index,
      files: files.map((f) => [...f]),
      congelades: 0,
      formats: [],
      desplegables: [],
      taules: [],
    };
  }

  /** Para guardar el estado en disco y seguir donde se dejó. */
  idActual(): number {
    return this.seguentId;
  }

  restaurarId(id: number): void {
    this.seguentId = Math.max(this.seguentId, id);
  }

  doc(id: string, pestanyes: { title: string; files?: unknown[][] }[]): void {
    this.docs.set(id, pestanyes.map((p, index) => this.nova(p.title, index, p.files)));
  }

  pestanyes(id: string): Pestanya[] {
    return [...(this.docs.get(id) ?? [])].sort((a, b) => a.index - b.index);
  }

  pestanya(id: string, titol: string): Pestanya | undefined {
    return this.docs.get(id)?.find((p) => p.title === titol);
  }

  private exigir(id: string, titol: string): Pestanya {
    const p = this.pestanya(id, titol);
    if (!p) throw new Error(`no hi ha ${titol}`);
    return p;
  }

  /** Borra una pestaña a mano, como haría la oficina. */
  esborrarPestanya(id: string, titol: string): void {
    const llista = this.docs.get(id) ?? [];
    const p = this.exigir(id, titol);
    this.docs.set(
      id,
      llista.filter((x) => x !== p).map((x) => ({ ...x, index: x.index > p.index ? x.index - 1 : x.index })),
    );
  }

  /** Añade una pestaña a mano al final (o donde se diga). */
  afegirPestanya(id: string, titol: string, files: unknown[][] = [], index?: number): Pestanya {
    const llista = this.docs.get(id) ?? [];
    const pos = index ?? llista.length;
    for (const p of llista) if (p.index >= pos) p.index++;
    const p = this.nova(titol, pos, files);
    llista.push(p);
    this.docs.set(id, llista);
    return p;
  }

  /** Las filas tal cual, sin recortar, para comprobar. */
  valors(id: string, titol: string): unknown[][] {
    return this.exigir(id, titol).files;
  }

  // ── Para montar hojas con formato, desplegables y tablas ────────────────
  posarTaula(id: string, titol: string, taula: Taula): void {
    this.exigir(id, titol).taules.push(structuredClone(taula));
  }

  taules(id: string, titol: string): Taula[] {
    return this.exigir(id, titol).taules;
  }

  /** Formato para las celdas [fila, col0..col1) de unas filas. */
  posarFormat(id: string, titol: string, files: [number, number], cols: [number, number], format: Format): void {
    const p = this.exigir(id, titol);
    for (let f = files[0]; f < files[1]; f++) {
      const fila = (p.formats[f] ??= []);
      for (let c = cols[0]; c < cols[1]; c++) fila[c] = { ...fila[c], ...format };
    }
  }

  format(id: string, titol: string, fila: number, col: number): Format | undefined {
    return this.exigir(id, titol).formats[fila]?.[col];
  }

  posarDesplegable(id: string, titol: string, files: [number, number], col: number, opcions: string[]): void {
    const p = this.exigir(id, titol);
    for (let f = files[0]; f < files[1]; f++) (p.desplegables[f] ??= [])[col] = [...opcions];
  }

  desplegable(id: string, titol: string, fila: number, col: number): string[] | undefined {
    return this.exigir(id, titol).desplegables[fila]?.[col];
  }

  // ── Lo que pasa dentro ──────────────────────────────────────────────────
  private error(status: number, missatge: string): Response {
    return new Response(JSON.stringify({ error: { code: status, message: missatge } }), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  private ok(cos: unknown): Response {
    return new Response(JSON.stringify(cos), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  /** La tabla que tiene esta celda en sus filas de datos, si la hay. */
  private taulaDe(p: Pestanya, fila: number, col: number): Taula | undefined {
    return p.taules.find(
      (t) => fila > t.fila && fila < t.fi && col >= t.col && col < t.col + t.columnes.length,
    );
  }

  /** De qué tipo es una celda: por su tabla, su desplegable o su formato. */
  private tipus(p: Pestanya, fila: number, col: number): { tipus: TipusColumna; opcions?: string[] } | null {
    const t = this.taulaDe(p, fila, col);
    if (t) return t.columnes[col - t.col];
    const opcions = p.desplegables[fila]?.[col];
    if (opcions) return { tipus: "DESPLEGABLE", opcions };
    // Solo un formato de fecha: el de miles o el de € no esperan nada.
    const numero = p.formats[fila]?.[col]?.numero;
    if (numero === "DATA" || numero === "DATA_HORA") return { tipus: "DATA" };
    return null;
  }

  /** Mete `n` filas en `on`, empujando lo de debajo. */
  private insertarFiles(p: Pestanya, on: number, n: number, perAppend = false): void {
    // [visto] La fila nueva copia formato y desplegables de la de encima.
    const formatDalt = on > 0 ? p.formats[on - 1] : undefined;
    const desplDalt = on > 0 ? p.desplegables[on - 1] : undefined;
    p.files.splice(on, 0, ...Array.from({ length: n }, () => [] as unknown[]));
    if (p.formats.length > on) p.formats.splice(on, 0, ...Array.from({ length: n }, () => (formatDalt ? structuredClone(formatDalt) : [])));
    else for (let i = 0; i < n; i++) p.formats[on + i] = formatDalt ? structuredClone(formatDalt) : [];
    if (p.desplegables.length > on) p.desplegables.splice(on, 0, ...Array.from({ length: n }, () => (desplDalt ? structuredClone(desplDalt) : [])));
    else for (let i = 0; i < n; i++) p.desplegables[on + i] = desplDalt ? structuredClone(desplDalt) : [];
    for (const t of p.taules) {
      if (on <= t.fila) {
        t.fila += n;
        t.fi += n;
      } else if (on < t.fi || (perAppend && on === t.fi)) {
        // Dentro de la tabla la alarga. Justo debajo: [visto] con append sí;
        // [suposició] con insertDimension no.
        t.fi += n;
      }
    }
  }

  /** Borra las filas [ini, fi). Devuelve un error si no se puede. */
  private esborrarFiles(p: Pestanya, ini: number, fi: number): string | null {
    const n = fi - ini;
    for (const t of p.taules) {
      if (ini <= t.fila && t.fila < fi) return `No es pot esborrar la fila de títols de la taula ${t.nom}`;
    }
    for (const t of p.taules) {
      if (fi <= t.fila) {
        t.fila -= n;
        t.fi -= n;
      } else if (ini < t.fi) {
        t.fi -= Math.min(fi, t.fi) - Math.max(ini, t.fila + 1);
      }
    }
    p.files.splice(ini, n);
    p.formats.splice(ini, n);
    p.desplegables.splice(ini, n);
    return null;
  }

  /** "'DIC 26'!A2:ZZ" → pestaña y límites (índices desde 0, fin incluido). */
  private rang(docId: string, a1: string) {
    const llista = this.docs.get(docId) ?? [];
    let full: Pestanya | undefined;
    let cel = a1;
    const m = a1.match(/^'((?:[^']|'')*)'!(.*)$/) ?? a1.match(/^([^!']+)!(.*)$/);
    if (m) {
      const titol = m[1].replace(/''/g, "'");
      full = llista.find((p) => p.title === titol);
      if (!full) return { error: `Unable to parse range: ${a1}` } as const;
      cel = m[2];
    } else {
      full = [...llista].sort((a, b) => a.index - b.index)[0];
    }
    const parts = cel.match(/^([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/i);
    if (!full || !parts) return { error: `Unable to parse range: ${a1}` } as const;
    const [, c1, f1, c2, f2] = parts;
    const unaCela = parts[3] === undefined && parts[4] === undefined;
    const colIni = c1 ? lletresAIndex(c1) : 0;
    const filaIni = f1 ? Number(f1) - 1 : 0;
    const colFi = unaCela ? (c1 ? colIni : Infinity) : c2 ? lletresAIndex(c2) : Infinity;
    const filaFi = unaCela ? (f1 ? filaIni : Infinity) : f2 ? Number(f2) - 1 : Infinity;
    return { full, colIni, filaIni, colFi, filaFi } as const;
  }

  private escriure(
    full: Pestanya,
    fila: number,
    col: number,
    valors: unknown[][],
    mode: string | null,
    filaInserida = false,
  ) {
    valors.forEach((filaValors, i) => {
      const f = fila + i;
      const cel = (full.files[f] ??= []);
      filaValors.forEach((v, j) => {
        const c = col + j;
        while (cel.length < c) cel.push("");
        const { valor, format } = mode === "USER_ENTERED" ? interpretar(v) : { valor: v, format: undefined };
        cel[c] = valor;
        // [visto] En una fila recién insertada, la columna de fecha de la tabla
        // se queda con el formato que haya heredado: no coge uno sola.
        const dataDeTaula = this.taulaDe(full, f, c)?.columnes[c - (this.taulaDe(full, f, c)?.col ?? 0)]?.tipus === "DATA";
        const esData = format === "DATA" || format === "DATA_HORA" || format === "ISO" || format?.startsWith("DIA_MES");
        if (format && !full.formats[f]?.[c]?.numero && !(filaInserida && dataDeTaula && esData)) {
          (full.formats[f] ??= [])[c] = { ...full.formats[f]?.[c], numero: format };
        }
        if (buida(valor)) return;
        const avisa = (motiu: string) =>
          this.avisos.push({ pestanya: full.title, cela: `${indexALletres(c)}${f + 1}`, valor, motiu });
        const t = this.tipus(full, f, c);
        if (t?.tipus === "DATA" && typeof valor !== "number") avisa("text en una columna de data");
        if (t?.tipus === "NUMERO" && typeof valor !== "number") avisa("text en una columna de número");
        if (t?.tipus === "DESPLEGABLE" && !t.opcions?.includes(String(valor))) {
          avisa(`no és cap opció del desplegable (${t.opcions?.join(", ")})`);
        }
        if (!this.taulaDe(full, f, c) && full.taules.some((x) => x.fi === f && c >= x.col && c < x.col + x.columnes.length)) {
          avisa("fila just sota la taula, fora d'ella");
        }
      });
    });
  }

  /** Cómo se ve una celda (FORMATTED_VALUE), en castellano. */
  private comEsVeu(p: Pestanya, fila: number, col: number, v: unknown): unknown {
    if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
    if (typeof v !== "number") return v;
    // [visto] Por el formato de la celda: el tipo de la columna no basta.
    const numero = p.formats[fila]?.[col]?.numero;
    if (numero === "DATA_HORA") return dataDeSerial(v, true);
    // [visto] "d/MM/yyyy" con hora dentro enseña solo el día.
    if (numero === "DATA") return dataDeSerial(v, false);
    const d = new Date(EPOCA + Math.floor(v) * 86_400_000);
    if (numero === "ISO") return d.toISOString().slice(0, 10);
    if (numero?.startsWith("DIA_MES")) return `${d.getUTCDate()}${numero.slice(7)}${d.getUTCMonth() + 1}`;
    if (numero === "HORA") {
      const min = Math.round((v - Math.floor(v)) * 1440);
      return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
    }
    const coma = (n: number) => String(n).replace(".", ",");
    if (numero === "PERCENT") return `${coma(Math.round(v * 10000) / 100)}%`;
    if (numero === "EUR") return `${coma(v)}€`;
    if (numero === "MILERS") {
      const [ent, dec] = String(Math.abs(v)).split(".");
      return `${v < 0 ? "-" : ""}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${dec ? `,${dec}` : ""}`;
    }
    return coma(v);
  }

  private llegir(docId: string, a1: string, unformatted: boolean): Response {
    const r = this.rang(docId, a1);
    if ("error" in r) return this.error(400, r.error!);
    const { full, colIni, filaIni, colFi, filaFi } = r;
    const files: unknown[][] = [];
    for (let i = filaIni; i <= Math.min(filaFi, full.files.length - 1); i++) {
      const fila = (full.files[i] ?? []).slice(colIni, colFi === Infinity ? undefined : colFi + 1);
      while (fila.length > 0 && buida(fila[fila.length - 1])) fila.pop();
      files.push(fila.map((v, j) => (buida(v) ? "" : unformatted ? v : this.comEsVeu(full, i, colIni + j, v))));
    }
    while (files.length > 0 && files[files.length - 1].length === 0) files.pop();
    return this.ok(files.length > 0 ? { range: a1, values: files } : { range: a1 });
  }

  /** Un error de Drive con el formato de Google: `errors[].reason` y, si toca, `details`. */
  private errorDrive(status: number, motiu: string, missatge: string, details: unknown[] = []): Response {
    return new Response(
      JSON.stringify({ error: { code: status, message: missatge, errors: [{ message: missatge, reason: motiu }], details } }),
      { status, headers: { "Content-Type": "application/json" } },
    );
  }

  /** Las tres llamadas de Drive que usa la app: crear, compartir y borrar. */
  private fetchDrive(href: string, init?: RequestInit): Response {
    const metode = init?.method ?? "GET";
    const url = new URL(href);
    const camí = url.pathname.replace(/^\/drive\/v3\/files\/?/, "");
    this.crides.push({ metode, ruta: `drive:${camí}${url.search}` });
    if (this.fallarSi?.(metode, `drive:${camí}`)) return this.error(503, "The service is currently unavailable.");
    const cos = init?.body ? JSON.parse(String(init.body)) : {};

    if (this.drive.fallada === "desactivada") {
      const activar = "https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=123456789";
      return this.errorDrive(
        403,
        "accessNotConfigured",
        `Google Drive API has not been used in project 123456789 before or it is disabled. Enable it by visiting ${activar} then retry. If you enabled this API recently, wait a few minutes for the action to propagate to our systems and retry.`,
        [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "SERVICE_DISABLED", domain: "googleapis.com", metadata: { service: "drive.googleapis.com", activationUrl: activar } }],
      );
    }

    // Crear
    if (camí === "" && metode === "POST") {
      if (this.drive.fallada === "quota") {
        return this.errorDrive(403, "storageQuotaExceeded", "The user's Drive storage quota has been exceeded.");
      }
      if (this.drive.fallada === "abast") {
        return this.errorDrive(403, "insufficientPermissions", "Request had insufficient authentication scopes.", [
          { "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" },
        ]);
      }
      if (cos.mimeType !== "application/vnd.google-apps.spreadsheet") {
        return this.errorDrive(400, "badRequest", "el simulador només crea fulls de càlcul");
      }
      const carpeta = cos.parents?.[0] ?? null;
      if (carpeta && !this.drive.carpetes.has(carpeta)) {
        return this.errorDrive(404, "notFound", `File not found: ${carpeta}.`);
      }
      this.drive.creats++;
      // Un id con la forma de los de Google: 44 caracteres.
      const id = `1sim${String(this.drive.creats).padStart(4, "0")}`.padEnd(44, "Xq7_-");
      // [visto] Uno nuevo trae una pestaña con id 0 y 26 columnas, que se
      // llama "Hoja 1", "Sheet1"… según el idioma de la cuenta.
      const p = this.nova("Sheet1", 0);
      p.sheetId = 0;
      this.docs.set(id, [p]);
      this.titols.set(id, cos.name);
      this.drive.fitxers.set(id, { nom: cos.name, carpeta, permisos: [] });
      return this.ok({ id });
    }

    const [id, sub] = camí.split("/");
    const fitxer = this.drive.fitxers.get(id);
    if (!fitxer) return this.errorDrive(404, "notFound", `File not found: ${id}.`);

    // Compartir
    if (sub === "permissions" && metode === "POST") {
      const correu = String(cos.emailAddress ?? "");
      if (this.drive.correusDolents.has(correu)) {
        return this.errorDrive(400, "invalidSharingRequest", `Bad Request. User message: "No es pot compartir amb ${correu}."`);
      }
      if (cos.type !== "user" || !["writer", "reader", "commenter"].includes(cos.role)) {
        return this.errorDrive(400, "invalid", "Invalid permission");
      }
      fitxer.permisos.push({ rol: cos.role, correu });
      return this.ok({ id: `perm-${fitxer.permisos.length}` });
    }

    // A la papelera: para la app es como borrarlo, que ya no lo ve nadie.
    if (sub === undefined && metode === "PATCH" && cos.trashed === true) {
      if (this.drive.noLlenca) return this.error(503, "The service is currently unavailable.");
      this.drive.fitxers.delete(id);
      this.docs.delete(id);
      this.titols.delete(id);
      return this.ok({ id });
    }

    // Borrar
    if (sub === undefined && metode === "DELETE") {
      if (this.drive.noEsborra) return this.error(503, "The service is currently unavailable.");
      this.drive.fitxers.delete(id);
      this.docs.delete(id);
      this.titols.delete(id);
      return new Response(null, { status: 204 });
    }
    return this.errorDrive(400, "badRequest", `ruta de Drive desconeguda al simulador: ${metode} ${camí}`);
  }

  /** El `fetch` que verá la app. */
  fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const href = String(url instanceof Request ? url.url : url);
    // Mapas: no se encuentra nada. La app tiene que seguir igual sin coordenadas.
    if (/^https:\/\/(maps|places|routes)\.googleapis\.com\//.test(href)) {
      return this.ok({ status: "ZERO_RESULTS", results: [], places: [] });
    }
    if (href.startsWith(DRIVE)) return this.fetchDrive(href, init);
    if (!href.startsWith(API)) throw new Error(`fetch inesperat: ${href}`);
    const metode = init?.method ?? "GET";
    const resta = href.slice(API.length);
    this.crides.push({ metode, ruta: decodeURIComponent(resta) });
    if (this.fallarSi?.(metode, decodeURIComponent(resta))) {
      return this.error(503, "The service is currently unavailable.");
    }
    const acces = this.acces.get(resta.split(/[/?:]/)[0]);
    if (acces === "cap" || (acces === "lector" && metode !== "GET")) {
      return this.error(403, "The caller does not have permission");
    }
    if (this.quota429 > 0) {
      this.quota429--;
      return this.error(429, "Quota exceeded for quota metric 'Read requests'");
    }

    const [docId, ...camí] = resta.split(/(?=[/?:])/);
    if (!this.docs.has(docId)) return this.error(404, "Requested entity was not found.");
    const ruta = camí.join("");
    const [path, query = ""] = ruta.split("?");
    const params = new URLSearchParams(query);
    const cos = init?.body ? JSON.parse(String(init.body)) : {};

    if (path === "" && metode === "GET") {
      return this.ok({
        properties: { title: this.titols.get(docId) ?? docId },
        sheets: this.pestanyes(docId).map((p) => ({
          properties: {
            sheetId: p.sheetId,
            title: p.title,
            index: p.index,
            gridProperties: { columnCount: p.columnes ?? 26, frozenRowCount: p.congelades },
          },
        })),
      });
    }

    if (path === ":batchUpdate") return this.batchUpdate(docId, cos.requests ?? []);

    if (path === "/values:batchUpdate") {
      for (const d of cos.data ?? []) {
        const r = this.rang(docId, d.range);
        if ("error" in r) return this.error(400, r.error!);
        this.escriure(r.full, r.filaIni, r.colIni, d.values, cos.valueInputOption ?? null);
      }
      return this.ok({});
    }

    const valors = path.match(/^\/values\/(.+?)(:append|:clear)?$/);
    if (valors) {
      const a1 = decodeURIComponent(valors[1]);
      const accio = valors[2];
      const r = this.rang(docId, a1);
      if ("error" in r) return this.error(400, r.error!);
      const mode = params.get("valueInputOption");

      if (accio === ":clear") {
        const { full, colIni, filaIni, colFi, filaFi } = r;
        for (let i = filaIni; i <= Math.min(filaFi, full.files.length - 1); i++) {
          const f = full.files[i] ?? [];
          for (let j = colIni; j <= Math.min(colFi, f.length - 1); j++) f[j] = "";
        }
        return this.ok({});
      }

      if (accio === ":append") {
        const { full, colIni, filaIni } = r;
        // La "tabla" empieza en la primera fila del rango; si tiene datos, se
        // añade debajo de su último bloque seguido.
        let on = filaIni;
        const ple = (i: number) => (full.files[i] ?? []).some((v) => !buida(v));
        if (ple(on)) while (ple(on)) on++;
        const inserir = params.get("insertDataOption") === "INSERT_ROWS";
        if (inserir) this.insertarFiles(full, on, cos.values.length, true);
        this.escriure(full, on, colIni, cos.values, mode, inserir);
        return this.ok({ updates: { updatedRange: `${on + 1}` } });
      }

      if (metode === "PUT") {
        this.escriure(r.full, r.filaIni, r.colIni, cos.values ?? [], mode);
        return this.ok({});
      }
      return this.llegir(docId, a1, params.get("valueRenderOption") === "UNFORMATTED_VALUE");
    }

    return this.error(400, `ruta desconeguda al simulador: ${metode} ${ruta}`);
  };

  /**
   * Un `:batchUpdate` es todo o nada en Google: si una petición falla, no se
   * aplica ninguna. Aquí igual: se trabaja sobre una copia y solo se guarda
   * si todas han ido bien.
   */
  private batchUpdate(docId: string, requests: Peticio[]): Response {
    const copia = structuredClone(this.docs.get(docId) ?? []);
    const resposta = this.aplicar(copia, requests);
    if (resposta.ok) {
      this.docs.set(docId, copia);
      for (const req of requests) {
        const titol = req.updateSpreadsheetProperties?.properties?.title;
        if (typeof titol === "string") this.titols.set(docId, titol);
      }
    }
    return resposta;
  }

  private aplicar(llista: Pestanya[], requests: Peticio[]): Response {
    const replies: unknown[] = [];
    const existeix = (t: string) => llista.some((p) => p.title === t);
    const perId = (id: number) => llista.find((x) => x.sheetId === id);
    for (const req of requests) {
      if (req.addSheet) {
        const titol = req.addSheet.properties.title;
        if (existeix(titol)) {
          return this.error(400, `Invalid requests[0].addSheet: A sheet with the name "${titol}" already exists. Please enter another name.`);
        }
        const p = this.nova(titol, llista.length);
        p.congelades = req.addSheet.properties.gridProperties?.frozenRowCount ?? 0;
        llista.push(p);
        replies.push({ addSheet: { properties: { sheetId: p.sheetId, title: p.title, index: p.index } } });
      } else if (req.duplicateSheet) {
        const { sourceSheetId, insertSheetIndex, newSheetName, newSheetId } = req.duplicateSheet;
        if (newSheetId !== undefined && perId(newSheetId)) {
          return this.error(400, `Invalid requests[0].duplicateSheet: Sheet with id ${newSheetId} already exists.`);
        }
        const font = perId(sourceSheetId);
        if (!font) return this.error(400, `No grid with id: ${sourceSheetId}`);
        if (existeix(newSheetName)) {
          return this.error(400, `Invalid requests[0].duplicateSheet: A sheet with the name "${newSheetName}" already exists. Please enter another name.`);
        }
        const pos = insertSheetIndex ?? llista.length;
        for (const p of llista) if (p.index >= pos) p.index++;
        const p: Pestanya = { ...structuredClone(font), sheetId: newSheetId ?? this.seguentId++, title: newSheetName, index: pos };
        // [doc] Dos tablas no pueden llamarse igual en un documento.
        const noms = new Set(llista.flatMap((x) => x.taules.map((t) => t.nom)));
        for (const t of p.taules) {
          let n = 1;
          while (noms.has(`${t.nom}_${n}`)) n++;
          t.nom = `${t.nom}_${n}`;
          noms.add(t.nom);
        }
        llista.push(p);
        replies.push({ duplicateSheet: { properties: { sheetId: p.sheetId, title: p.title, index: p.index } } });
      } else if (req.deleteDimension) {
        const { sheetId, dimension, startIndex, endIndex } = req.deleteDimension.range;
        const p = perId(sheetId);
        if (!p) return this.error(400, `No grid with id: ${sheetId}`);
        if (dimension !== "ROWS") return this.error(400, "el simulador només esborra files");
        const error = this.esborrarFiles(p, startIndex, endIndex);
        if (error) return this.error(400, error);
        replies.push({});
      } else if (req.updateCells) {
        const { range, fields, rows, start } = req.updateCells;
        if (rows !== undefined) {
          // Escribir celdas: solo `stringValue` y la negrita, que es lo que manda la app.
          const p = perId(start?.sheetId);
          if (!p) return this.error(400, `No grid with id: ${start?.sheetId}`);
          const camps = String(fields).split(",").map((x) => x.trim());
          for (const [i, fila] of (rows as Peticio[]).entries()) {
            const f = (start.rowIndex ?? 0) + i;
            for (const [j, cela] of ((fila.values ?? []) as Peticio[]).entries()) {
              const c = (start.columnIndex ?? 0) + j;
              if (c >= (p.columnes ?? 26)) {
                return this.error(400, `Invalid requests[0].updateCells: GridCoordinate.columnIndex[${c}] is after last column in grid[${p.sheetId}]`);
              }
              if (camps.includes("userEnteredValue")) {
                const v = cela.userEnteredValue;
                const valor = v === undefined ? "" : (v.stringValue ?? v.numberValue ?? v.boolValue ?? "");
                while (p.files.length <= f) p.files.push([]);
                p.files[f][c] = valor;
              }
              if (camps.includes("userEnteredFormat.textFormat.bold")) {
                const fmt = (p.formats[f] ??= []);
                fmt[c] = { ...fmt[c], negreta: Boolean(cela.userEnteredFormat?.textFormat?.bold) };
              }
            }
          }
          replies.push({});
          continue;
        }
        const p = perId(range.sheetId);
        if (!p) return this.error(400, `No grid with id: ${range.sheetId}`);
        const camps = String(fields).split(",").map((s) => s.trim());
        const tot = camps.includes("*");
        const f0 = range.startRowIndex ?? 0;
        const c0 = range.startColumnIndex ?? 0;
        const fiFila = (arr: unknown[][]) => Math.min(range.endRowIndex ?? arr.length, arr.length);
        const buidar = <T,>(arr: T[][], valor: (fila: T[], c: number) => void) => {
          for (let i = f0; i < fiFila(arr as unknown[][]); i++) {
            const fila = arr[i] ?? [];
            for (let j = c0; j < Math.min(range.endColumnIndex ?? fila.length, fila.length); j++) valor(fila, j);
          }
        };
        if (tot || camps.includes("userEnteredValue")) buidar(p.files, (f, j) => (f[j] = ""));
        if (tot || camps.includes("userEnteredFormat")) buidar(p.formats, (f, j) => (f[j] = undefined));
        if (tot || camps.includes("dataValidation")) buidar(p.desplegables, (f, j) => (f[j] = undefined));
        replies.push({});
      } else if (req.deleteSheet) {
        const i = llista.findIndex((x) => x.sheetId === req.deleteSheet.sheetId);
        if (i < 0) return this.error(400, `No grid with id: ${req.deleteSheet.sheetId}`);
        const [fora] = llista.splice(i, 1);
        for (const x of llista) if (x.index > fora.index) x.index--;
        replies.push({});
      } else if (req.updateSheetProperties) {
        const { properties } = req.updateSheetProperties;
        const p = perId(properties.sheetId);
        if (!p) return this.error(400, `No grid with id: ${properties.sheetId}`);
        const camps = String(req.updateSheetProperties.fields ?? "").split(",").map((x) => x.trim());
        if (camps.includes("title") && properties.title !== undefined && properties.title !== p.title) {
          if (existeix(properties.title)) {
            return this.error(400, `Invalid requests[0].updateSheetProperties: A sheet with the name "${properties.title}" already exists. Please enter another name.`);
          }
          p.title = properties.title;
        }
        if (properties.gridProperties?.frozenRowCount !== undefined) p.congelades = properties.gridProperties.frozenRowCount;
        replies.push({});
      } else if (req.appendDimension) {
        const { sheetId, dimension, length } = req.appendDimension;
        const p = perId(sheetId);
        if (!p) return this.error(400, `No grid with id: ${sheetId}`);
        if (dimension === "COLUMNS") p.columnes = (p.columnes ?? 26) + length;
        replies.push({});
      } else if (req.updateSpreadsheetProperties) {
        // El título del documento: lo guarda `batchUpdate` si todo va bien.
        replies.push({});
      } else {
        return this.error(400, `petició desconeguda al simulador: ${Object.keys(req).join(",")}`);
      }
    }
    return this.ok({ replies });
  }
}
