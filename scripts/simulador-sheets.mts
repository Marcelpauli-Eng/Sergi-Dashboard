/**
 * Un Google Sheets de mentira, en memoria, para probar el código del servidor
 * (lib/sheets) sin tocar ninguna hoja de verdad.
 *
 * Imita lo que la app usa de la API, con el comportamiento que importa:
 *
 * - Leer un rango devuelve las filas vacías de DELANTE como `[]` y quita las
 *   de detrás, igual que Google. Sin pedir nada, los números vuelven como
 *   texto (FORMATTED_VALUE); con UNFORMATTED_VALUE, como números.
 * - `:append` con INSERT_ROWS mete filas nuevas donde empieza la tabla
 *   vacía, empujando las de debajo.
 * - Duplicar, añadir o crear una pestaña con un nombre que ya existe da el
 *   400 "already exists" de Google.
 * - Un rango con una pestaña que no existe da el 400 "Unable to parse range".
 *
 * No imita lo que la app no usa (formato, tablas, validaciones): eso solo se
 * ve contra Google de verdad.
 */

export interface Pestanya {
  sheetId: number;
  title: string;
  index: number;
  files: unknown[][];
  congelades: number;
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

function lletresAIndex(lletres: string): number {
  let n = 0;
  for (const c of lletres.toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function buida(v: unknown): boolean {
  return v === undefined || v === null || v === "";
}

export class SimuladorSheets {
  docs = new Map<string, Pestanya[]>();
  crides: Crida[] = [];
  private seguentId = 1000;
  /** Cuántas respuestas 429 dar antes de contestar bien. */
  quota429 = 0;
  /**
   * Para provocar un fallo a mitad: si devuelve `true` para una llamada,
   * Google contesta 503 a esa llamada (y a las mismas de después).
   */
  fallarSi: ((metode: string, ruta: string) => boolean) | null = null;

  doc(id: string, pestanyes: { title: string; files?: unknown[][] }[]): void {
    this.docs.set(
      id,
      pestanyes.map((p, index) => ({
        sheetId: this.seguentId++,
        title: p.title,
        index,
        files: (p.files ?? []).map((f) => [...f]),
        congelades: 0,
      })),
    );
  }

  pestanyes(id: string): Pestanya[] {
    return [...(this.docs.get(id) ?? [])].sort((a, b) => a.index - b.index);
  }

  pestanya(id: string, titol: string): Pestanya | undefined {
    return this.docs.get(id)?.find((p) => p.title === titol);
  }

  /** Borra una pestaña a mano, como haría la oficina. */
  esborrarPestanya(id: string, titol: string): void {
    const llista = this.docs.get(id) ?? [];
    const p = llista.find((x) => x.title === titol);
    if (!p) throw new Error(`no hi ha ${titol}`);
    this.docs.set(
      id,
      llista.filter((x) => x !== p).map((x) => ({ ...x, index: x.index > p.index ? x.index - 1 : x.index })),
    );
  }

  /** Añade una pestaña a mano al final (o donde se diga). */
  afegirPestanya(id: string, titol: string, files: unknown[][] = [], index?: number): void {
    const llista = this.docs.get(id) ?? [];
    const pos = index ?? llista.length;
    for (const p of llista) if (p.index >= pos) p.index++;
    llista.push({ sheetId: this.seguentId++, title: titol, index: pos, files: files.map((f) => [...f]), congelades: 0 });
    this.docs.set(id, llista);
  }

  /** Las filas tal cual, sin recortar, para comprobar. */
  valors(id: string, titol: string): unknown[][] {
    const p = this.pestanya(id, titol);
    if (!p) throw new Error(`no hi ha ${titol}`);
    return p.files;
  }

  private error(status: number, missatge: string): Response {
    return new Response(JSON.stringify({ error: { code: status, message: missatge } }), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  private ok(cos: unknown): Response {
    return new Response(JSON.stringify(cos), { status: 200, headers: { "Content-Type": "application/json" } });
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

  private convertir(v: unknown, mode: string | null): unknown {
    if (typeof v !== "string" || mode !== "USER_ENTERED") return v;
    if (v.startsWith("'")) return v.slice(1);
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v;
  }

  private escriure(full: Pestanya, fila: number, col: number, valors: unknown[][], mode: string | null) {
    valors.forEach((filaValors, i) => {
      const f = (full.files[fila + i] ??= []);
      filaValors.forEach((v, j) => {
        while (f.length < col + j) f.push("");
        f[col + j] = this.convertir(v, mode);
      });
    });
  }

  private llegir(docId: string, a1: string, unformatted: boolean): Response {
    const r = this.rang(docId, a1);
    if ("error" in r) return this.error(400, r.error!);
    const { full, colIni, filaIni, colFi, filaFi } = r;
    const files: unknown[][] = [];
    for (let i = filaIni; i <= Math.min(filaFi, full.files.length - 1); i++) {
      const fila = (full.files[i] ?? []).slice(colIni, colFi === Infinity ? undefined : colFi + 1);
      while (fila.length > 0 && buida(fila[fila.length - 1])) fila.pop();
      files.push(fila.map((v) => (buida(v) ? "" : unformatted ? v : typeof v === "number" ? String(v) : v)));
    }
    while (files.length > 0 && files[files.length - 1].length === 0) files.pop();
    return this.ok(files.length > 0 ? { range: a1, values: files } : { range: a1 });
  }

  /** El `fetch` que verá la app. */
  fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const href = String(url instanceof Request ? url.url : url);
    // Mapas: no se encuentra nada. La app tiene que seguir igual sin coordenadas.
    if (/^https:\/\/(maps|places|routes)\.googleapis\.com\//.test(href)) {
      return this.ok({ status: "ZERO_RESULTS", results: [], places: [] });
    }
    if (!href.startsWith(API)) throw new Error(`fetch inesperat: ${href}`);
    const metode = init?.method ?? "GET";
    const resta = href.slice(API.length);
    this.crides.push({ metode, ruta: decodeURIComponent(resta) });
    if (this.fallarSi?.(metode, decodeURIComponent(resta))) {
      return this.error(503, "The service is currently unavailable.");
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

    // Propiedades del documento.
    if (path === "" && metode === "GET") {
      return this.ok({
        sheets: this.pestanyes(docId).map((p) => ({
          properties: { sheetId: p.sheetId, title: p.title, index: p.index },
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
        if (params.get("insertDataOption") === "INSERT_ROWS") {
          full.files.splice(on, 0, ...cos.values.map(() => [] as unknown[]));
        }
        this.escriure(full, on, colIni, cos.values, mode);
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
    const copia = (this.docs.get(docId) ?? []).map((p) => ({ ...p, files: p.files.map((f) => [...f]) }));
    const resposta = this.aplicar(copia, requests);
    if (resposta.ok) this.docs.set(docId, copia);
    return resposta;
  }

  private aplicar(llista: Pestanya[], requests: Peticio[]): Response {
    const replies: unknown[] = [];
    const existeix = (t: string) => llista.some((p) => p.title === t);
    for (const req of requests) {
      if (req.addSheet) {
        const titol = req.addSheet.properties.title;
        if (existeix(titol)) {
          return this.error(400, `Invalid requests[0].addSheet: A sheet with the name "${titol}" already exists. Please enter another name.`);
        }
        const p: Pestanya = { sheetId: this.seguentId++, title: titol, index: llista.length, files: [], congelades: req.addSheet.properties.gridProperties?.frozenRowCount ?? 0 };
        llista.push(p);
        replies.push({ addSheet: { properties: { sheetId: p.sheetId, title: p.title, index: p.index } } });
      } else if (req.duplicateSheet) {
        const { sourceSheetId, insertSheetIndex, newSheetName, newSheetId } = req.duplicateSheet;
        if (newSheetId !== undefined && llista.some((p) => p.sheetId === newSheetId)) {
          return this.error(400, `Invalid requests[0].duplicateSheet: Sheet with id ${newSheetId} already exists.`);
        }
        const font = llista.find((p) => p.sheetId === sourceSheetId);
        if (!font) return this.error(400, `No grid with id: ${sourceSheetId}`);
        if (existeix(newSheetName)) {
          return this.error(400, `Invalid requests[0].duplicateSheet: A sheet with the name "${newSheetName}" already exists. Please enter another name.`);
        }
        const pos = insertSheetIndex ?? llista.length;
        for (const p of llista) if (p.index >= pos) p.index++;
        const p: Pestanya = {
          sheetId: newSheetId ?? this.seguentId++,
          title: newSheetName,
          index: pos,
          files: font.files.map((f) => [...f]),
          congelades: font.congelades,
        };
        llista.push(p);
        replies.push({ duplicateSheet: { properties: { sheetId: p.sheetId, title: p.title, index: p.index } } });
      } else if (req.deleteDimension) {
        const { sheetId, dimension, startIndex, endIndex } = req.deleteDimension.range;
        const p = llista.find((x) => x.sheetId === sheetId);
        if (!p) return this.error(400, `No grid with id: ${sheetId}`);
        if (dimension !== "ROWS") return this.error(400, "el simulador només esborra files");
        p.files.splice(startIndex, endIndex - startIndex);
        replies.push({});
      } else if (req.updateCells) {
        // Solo lo que usa la app: vaciar valores (sin `rows`) de un rango.
        const { range, fields, rows } = req.updateCells;
        const p = llista.find((x) => x.sheetId === range.sheetId);
        if (!p) return this.error(400, `No grid with id: ${range.sheetId}`);
        if (rows !== undefined || !String(fields).includes("userEnteredValue")) {
          return this.error(400, "el simulador només buida valors amb updateCells");
        }
        const f0 = range.startRowIndex ?? 0;
        const f1 = range.endRowIndex ?? p.files.length;
        const c0 = range.startColumnIndex ?? 0;
        for (let i = f0; i < Math.min(f1, p.files.length); i++) {
          const f = p.files[i] ?? [];
          const c1 = range.endColumnIndex ?? f.length;
          for (let j = c0; j < Math.min(c1, f.length); j++) f[j] = "";
        }
        replies.push({});
      } else if (req.deleteSheet) {
        const i = llista.findIndex((x) => x.sheetId === req.deleteSheet.sheetId);
        if (i < 0) return this.error(400, `No grid with id: ${req.deleteSheet.sheetId}`);
        const [fora] = llista.splice(i, 1);
        for (const x of llista) if (x.index > fora.index) x.index--;
        replies.push({});
      } else if (req.updateSheetProperties) {
        const { properties } = req.updateSheetProperties;
        const p = llista.find((x) => x.sheetId === properties.sheetId);
        if (!p) return this.error(400, `No grid with id: ${properties.sheetId}`);
        if (properties.gridProperties?.frozenRowCount !== undefined) p.congelades = properties.gridProperties.frozenRowCount;
        replies.push({});
      } else {
        return this.error(400, `petició desconeguda al simulador: ${Object.keys(req).join(",")}`);
      }
    }
    return this.ok({ replies });
  }
}
