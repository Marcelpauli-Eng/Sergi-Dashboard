/**
 * Elección automática de la pestaña del mes en curso.
 *
 * La hoja de la oficina tiene una pestaña por mes ("Octubre 2024",
 * "Novembre 2024"…), así que apuntar `GOOGLE_SHEET_TAB` a una en concreto
 * obligaría a cambiar la variable de entorno —y a redesplegar— cada día 1.
 * En vez de eso, la app pregunta a Google qué pestañas hay y elige la que
 * corresponde a hoy.
 *
 * Deliberadamente no impone un formato de nombre: reconoce el mes escrito en
 * catalán o castellano, entero o abreviado, con el año de dos o cuatro
 * cifras, y también en forma numérica. Pedirle a la oficina que renombre 22
 * pestañas sería la forma más rápida de que esto dejara de funcionar.
 *
 * `GOOGLE_SHEET_TAB`, si se define, manda: es la vía de escape para cuando
 * haga falta apuntar a una pestaña concreta.
 */

/**
 * El ID de una hoja de cálculo, venga como venga.
 *
 * El ID es el trozo de la URL entre `/d/` y `/edit`, pero lo que uno tiene
 * en el portapapeles al configurar esto es la URL entera. Pegarla deja la
 * app pidiéndole a Google un documento que no existe, y el 404 que devuelve
 * no dice en ningún sitio que el problema sea ese.
 *
 * Se acepta la URL completa y se saca el ID. Si no parece una URL, se
 * devuelve tal cual sin espacios: puede ser ya el ID, y no es cosa de esta
 * función decidir si es válido — de eso se encarga Google.
 */
export function sheetIdFrom(raw: string): string {
  const limpio = raw.trim();
  /*
    .../spreadsheets/d/<ID>/edit  —  el ID no lleva ni barras ni signos.

    El `/u/0/` del medio lo mete Google cuando hay varias cuentas abiertas,
    que es lo normal en un ordenador de trabajo: sin contemplarlo, la URL
    más habitual de todas era justo la que no se reconocía.
  */
  const deUrl = limpio.match(/\/spreadsheets(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]+)/);
  if (deUrl) return deUrl[1];
  return limpio;
}

// Con extensión .ts a propósito: scripts/check-sheet.mts importa este módulo
// y lo ejecuta Node directamente, que exige la extensión explícita. Ver la
// nota de "allowImportingTsExtensions" en tsconfig.json.
import { normalizeHeader } from "./sheet-schema.ts";

/** Meses en catalán y castellano, de enero (índice 0) a diciembre. */
const MONTH_NAMES: readonly (readonly string[])[] = [
  ["gener", "enero"],
  ["febrer", "febrero"],
  ["marc", "marzo"], // "març" pierde la cedilla al normalizar
  ["abril", "abril"],
  ["maig", "mayo"],
  ["juny", "junio"],
  ["juliol", "julio"],
  ["agost", "agosto"],
  ["setembre", "septiembre", "setiembre"],
  ["octubre", "octubre"],
  ["novembre", "noviembre"],
  ["desembre", "diciembre"],
];

/**
 * Nombres normalizados que identifican un mes sin decir de qué año es.
 * Incluye la abreviatura de tres letras ("oct", "des"), habitual en pestañas.
 */
function monthWords(monthIndex: number): string[] {
  const words = new Set<string>();
  for (const name of MONTH_NAMES[monthIndex]) {
    words.add(name);
    words.add(name.slice(0, 3));
  }
  return [...words];
}

/**
 * Textos que, encontrados dentro del nombre de una pestaña, la identifican
 * como la de este mes Y este año. Se devuelven para poder mostrarlos en el
 * mensaje de error cuando no hay ninguna coincidencia.
 */
export function monthTabNeedles(month: string): string[] {
  const [year, mm] = month.split("-");
  const monthIndex = Number(mm) - 1;
  if (!year || Number.isNaN(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return [];
  }

  const year2 = year.slice(2);
  const needles = new Set<string>();

  for (const word of monthWords(monthIndex)) {
    needles.add(word + year);
    needles.add(word + year2);
    // "2024 Octubre" además de "Octubre 2024".
    needles.add(year + word);
  }

  // Formas numéricas: 10/2024, 2024-10, 10-24.
  needles.add(mm + year);
  needles.add(year + mm);
  needles.add(mm + year2);

  return [...needles];
}

/**
 * Busca entre `tabs` la pestaña correspondiente a `month` ("YYYY-MM").
 *
 * Devuelve `null` si no encuentra ninguna, o si el nombre del mes aparece en
 * varias y no hay forma de decidir. Nunca adivina: es preferible un error
 * explicando qué pestañas hay que leer la del mes equivocado.
 */
export function findMonthTab(tabs: string[], month: string): string | null {
  const entries = tabs.map((tab) => ({
    tab,
    key: normalizeHeader(tab),
    month: parseTabMonth(tab),
  }));

  // 1. La pestaña dice explícitamente este mes de este año.
  const exact = entries.find((entry) => entry.month === month);
  if (exact) return exact.tab;

  // Una pestaña que declara otro mes queda descartada para los intentos
  // laxos que vienen: "Agost 2025" no puede ser el agosto de 2026 por mucho
  // que comparta el nombre del mes.
  const undated = entries.filter((entry) => entry.month === null);

  // 2. Formas que identifican el mes pero que no sabemos fechar por sí
  //    solas, como "08-26".
  let best: { tab: string; length: number } | null = null;
  for (const needle of monthTabNeedles(month)) {
    for (const { tab, key } of undated) {
      if (key.includes(needle) && (best === null || needle.length > best.length)) {
        best = { tab, length: needle.length };
      }
    }
  }
  if (best) return best.tab;

  // 3. Solo el nombre del mes, sin año. Válido únicamente si no hay
  //    ambigüedad: con dos pestañas "Octubre" sueltas no hay forma de saber.
  const monthIndex = Number(month.split("-")[1]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return null;

  const words = monthWords(monthIndex);
  const matches = undated.filter(({ key }) =>
    words.some((word) => key.includes(word)),
  );
  return matches.length === 1 ? matches[0].tab : null;
}

function isYear(value: number): boolean {
  return value >= 2000 && value <= 2099;
}

/** El año que aparezca entre las cifras del nombre: 2026, o 26 → 2026. */
function yearFrom(digitRuns: string[]): number | null {
  const long = digitRuns.find((run) => run.length === 4 && isYear(Number(run)));
  if (long) return Number(long);
  const short = digitRuns.find((run) => run.length === 2);
  return short ? 2000 + Number(short) : null;
}

function stamp(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * De qué mes es una pestaña, deducido de su nombre. Devuelve "YYYY-MM", o
 * `null` si el nombre no dice mes y año (una pestaña "Resum" o "Històric").
 *
 * Es lo que permite ordenar las pestañas por antigüedad sin depender de en
 * qué orden las tenga colocadas la oficina dentro del documento.
 */
export function parseTabMonth(title: string): string | null {
  const key = normalizeHeader(title);
  const digitRuns = key.match(/\d+/g) ?? [];

  // 1. Nombre del mes. Gana la palabra más larga: en "marc" no debe decidir
  //    la abreviatura "mar", ni "juny" resolverse como "jun" de otro mes.
  let monthIndex = -1;
  let matched = 0;
  for (let i = 0; i < MONTH_NAMES.length; i++) {
    for (const word of monthWords(i)) {
      if (key.includes(word) && word.length > matched) {
        monthIndex = i;
        matched = word.length;
      }
    }
  }

  if (monthIndex >= 0) {
    const year = yearFrom(digitRuns);
    // Sin año no se puede situar en el tiempo: "Octubre" a secas es
    // ambiguo en un documento que abarca dos años.
    return year === null ? null : stamp(year, monthIndex + 1);
  }

  // 2. Forma numérica de seis cifras: 202410 (2024-10) o 102024 (10/2024).
  const run = digitRuns.find((d) => d.length === 6);
  if (run) {
    const yearFirst = Number(run.slice(0, 4));
    const monthLast = Number(run.slice(4));
    if (isYear(yearFirst) && monthLast >= 1 && monthLast <= 12) {
      return stamp(yearFirst, monthLast);
    }
    const yearLast = Number(run.slice(2));
    const monthFirst = Number(run.slice(0, 2));
    if (isYear(yearLast) && monthFirst >= 1 && monthFirst <= 12) {
      return stamp(yearLast, monthFirst);
    }
  }

  return null;
}

/**
 * La pestaña más reciente que no sea posterior a `month`.
 *
 * Es la red de seguridad para cuando aún no se ha creado la del mes nuevo:
 * más vale seguir leyendo la de julio —donde simplemente no habrá pedidos
 * con fecha de hoy— que dejar la app muerta el día 1 hasta que alguien se
 * acuerde de crear la pestaña.
 */
export function findLatestTabUpTo(tabs: string[], month: string): string | null {
  let best: { tab: string; month: string } | null = null;

  for (const tab of tabs) {
    const tabMonth = parseTabMonth(tab);
    if (tabMonth === null || tabMonth > month) continue;
    if (best === null || tabMonth > best.month) best = { tab, month: tabMonth };
  }

  return best?.tab ?? null;
}

/**
 * Qué fulls enseña el selector, del más viejo al más nuevo.
 *
 * Antes eran "las doce últimas pestañas" en el orden en que estuvieran
 * colocadas en el documento, dando por hecho que ese orden era el del
 * calendario. Basta con que la oficina deje una pestaña en otro sitio —o
 * tenga alguna que no es un mes al final— para que el mes en curso se quede
 * fuera: "DIC 26" no salía en "Tria un full" y no había forma de elegirlo ni
 * de mover comandas ahí.
 *
 * Ahora manda el mes que dice el nombre: los `maxim` más recientes hasta el
 * de `avui` ("AAAA-MM"), más los que ya estén creados por delante, que son
 * justo los que se buscan para pasar una comanda al mes que viene.
 *
 * Las que no dicen de qué mes son se quedan fuera si hay alguna que sí: en
 * el documento de la oficina son "MARÇ", "ABRIL", "MAIG" y "JUNY" de 2025,
 * que sin año no se saben colocar y no hay nadie que las busque. Solo un
 * documento sin ningún mes ("Comandes" a secas) enseña las suyas.
 */
export function fullsDelSelector(tabs: string[], avui: string, maxim = 12): string[] {
  const senseMes: string[] = [];
  const ambMes: { tab: string; mes: string; posicio: number }[] = [];
  tabs.forEach((tab, posicio) => {
    const mes = parseTabMonth(tab);
    if (mes === null) senseMes.push(tab);
    else ambMes.push({ tab, mes, posicio });
  });
  // Dos pestañas del mismo mes ("NOV 26" y su copia) quedan como estaban.
  ambMes.sort((a, b) => a.mes.localeCompare(b.mes) || a.posicio - b.posicio);

  if (ambMes.length === 0) return senseMes;

  const finsAvui = ambMes.filter((e) => e.mes <= avui).slice(-maxim);
  const perDavant = ambMes.filter((e) => e.mes > avui);
  return [...finsAvui, ...perDavant].map((e) => e.tab);
}

/**
 * De qué pestaña copiar la cabecera de un full que está en blanco.
 *
 * La oficina estrena el mes creando la pestaña vacía, sin ni la fila de
 * títulos. La cabecera se saca del mes anterior más reciente del mismo
 * documento, que es lo que haría la oficina a mano. `null` si `full` no dice
 * de qué mes es —una "Resum" en blanco no se rellena— o no hay ninguno antes.
 */
export function capcaleraPerFullBuit(tabs: string[], full: string): string | null {
  const mes = parseTabMonth(full);
  if (!mes) return null;
  return findLatestTabUpTo(
    tabs.filter((tab) => tab !== full),
    mes,
  );
}

/** El mes siguiente a "AAAA-MM", con el mismo formato. */
export function mesSeguent(mes: string): string {
  const [any, mm] = mes.split("-").map(Number);
  return mm === 12 ? `${any + 1}-01` : `${any}-${String(mm + 1).padStart(2, "0")}`;
}

/**
 * Si el botón del menú puede ofrecer crear `nom` hoy (`avui`, "AAAA-MM").
 *
 * Hasta el mes que viene y no más: recién creado enero, el botón ya decía
 * "+ FEB 27", y dos toques de más eran dos meses vacíos que nadie había
 * pedido. Un mes atrasado sí: si la oficina no creó noviembre, se crea.
 */
export function esPotCrear(nom: string, avui: string): boolean {
  const mes = parseTabMonth(nom);
  return mes !== null && mes <= mesSeguent(avui);
}

/** Cómo se llama cada mes si la oficina no ha usado nunca ese mes. */
const ABREVIATURES = [
  "GEN", "FEB", "MAR", "ABR", "MAI", "JUNY", "JUL", "AGO", "SET", "OCT", "NOV", "DES",
] as const;

/**
 * El mes que toca crear con el botón del menú, y de cuál se copia.
 *
 * Cada mes la oficina creaba la pestaña a mano, y cada vez salía un poco
 * distinta: DIC 26 con una fila en blanco encima de los títulos, que dejó la
 * app sin sincronizar. Ahora se crea desde la app copiando el último mes.
 *
 * - `de`: el mes más reciente del documento (por su nombre, no por dónde
 *   esté). Es el que se duplica.
 * - `nom`: el mes siguiente, escrito como la oficina escribió ese mismo mes
 *   la última vez —"GEN 26" da "GEN 27"; "DIC 26", "DIC 27"—. Si nunca lo ha
 *   escrito, "GEN 27" con la abreviatura de `ABREVIATURES`.
 *
 * `null` si no hay ningún mes del que partir.
 */
export function seguentFull(tabs: string[]): { nom: string; de: string } | null {
  let darrer: { tab: string; mes: string } | null = null;
  for (const tab of tabs) {
    const mes = parseTabMonth(tab);
    if (mes && (darrer === null || mes > darrer.mes)) darrer = { tab, mes };
  }
  if (!darrer) return null;

  const [any, mm] = darrer.mes.split("-").map(Number);
  const nouAny = mm === 12 ? any + 1 : any;
  const nouMes = mm === 12 ? 1 : mm + 1;

  /*
    El nombre, del mismo mes de otro año: el más reciente, con palabra (no
    "01/2026") y que no sea una copia ("Copia de NOV 26"). Se cambia solo el
    año, con las mismas cifras que tenía.
  */
  let model: { tab: string; mes: string } | null = null;
  for (const tab of tabs) {
    const mes = parseTabMonth(tab);
    if (!mes || Number(mes.slice(5)) !== nouMes) continue;
    if (!/[a-zà-ü]{3}/i.test(tab) || /c[oò]pia|copy/i.test(tab)) continue;
    if (model === null || mes > model.mes) model = { tab, mes };
  }
  const yy = String(nouAny).slice(2);
  const nom = model
    ? model.tab.replace(/\d{4}|\d{2}/, (xifres) => (xifres.length === 4 ? String(nouAny) : yy))
    : `${ABREVIATURES[nouMes - 1]} ${yy}`;

  // Que el nombre salga del mes que toca, y que no esté ya.
  const esperat = `${nouAny}-${String(nouMes).padStart(2, "0")}`;
  if (parseTabMonth(nom) !== esperat || tabs.some((t) => t.trim() === nom.trim())) {
    return { nom: `${ABREVIATURES[nouMes - 1]} ${yy}`, de: darrer.tab };
  }
  return { nom, de: darrer.tab };
}

/**
 * Qué pestaña hay que crear en el segundo documento para apuntar ahí una
 * comanda del mes de `full` (una pestaña del documento de siempre).
 *
 * La otra empresa no crea sus meses al ritmo de la oficina: estás en
 * "SET 26", creas una comanda suya y en su hoja no hay septiembre. Se crea
 * con el MISMO nombre que el full de siempre, para que los dos documentos
 * se lean igual.
 *
 * La cabecera, de su propio mes anterior si tiene alguno —que sus pestañas
 * sigan pareciéndose entre ellas—; si no tiene ninguno (`cabeceraDe` es
 * `null`), la del full de siempre.
 *
 * `null`: no hay que crear nada. O ya está ese mes, o `full` no dice de qué
 * mes es —una pestaña "Resum" no se copia a ningún sitio—.
 */
export function pestanyaACrear(
  tabs: string[],
  full: string,
): { titol: string; cabeceraDe: string | null } | null {
  const mes = parseTabMonth(full);
  if (!mes || findMonthTab(tabs, mes)) return null;
  return { titol: full, cabeceraDe: findLatestTabUpTo(tabs, mes) };
}

/**
 * Qué pestaña usar para un mes, y si hay que crearla.
 *
 * Está aparte y sin red porque es donde se ha equivocado dos veces: un mes
 * que se lee distinto del que se escribe deja comandas que no salen por
 * ningún lado, y eso no se ve hasta que alguien las echa de menos. Las
 * llamadas a Google están en `resolverPestanya`; la decisión, aquí.
 *
 * - `usa`: ese mes ya está en el documento.
 * - `crea`: no está y toca crearlo, con el nombre que trae el documento de
 *   siempre. Solo el segundo documento, y solo del mes en curso o de uno por
 *   venir: así la otra empresa estrena el mes a la vez que la oficina, sin
 *   esperar a que alguien apunte la primera comanda.
 * - `enrere`: no está, pero hay un mes anterior del que tirar. Es lo de
 *   siempre para el documento de la oficina, que es el que manda el mes.
 * - `falta`: no hay nada que hacer y hay que decirlo.
 *
 * `nom` es cómo se llamaría la pestaña de ese mes en el documento de siempre
 * —"OCT 26"—, para crearla igual en el otro. `null` si no se sabe.
 */
export function planDelFull(opcions: {
  /** Las pestañas que tiene ESE documento. */
  tabs: string[];
  /** El mes que se quiere, "AAAA-MM". */
  mes: string;
  /** Cómo nombra ese mes el documento de siempre, si se sabe. */
  nom: string | null;
  /** El mes de hoy, "AAAA-MM". */
  avui: string;
  /** Si es el segundo documento, que es el único que sigue al primero. */
  segon: boolean;
  /**
   * La hoja de un cliente, que es nuestra: el mes que se mire se le crea
   * siempre, aunque ya haya pasado. Cambiar de full en la app lo estrena allí.
   */
  sempre?: boolean;
}):
  | { fes: "usa"; full: string }
  | { fes: "crea"; full: string }
  | { fes: "enrere"; full: string }
  | { fes: "falta" } {
  const { tabs, mes, nom, avui, segon, sempre } = opcions;

  const delMes = findMonthTab(tabs, mes);
  if (delMes) return { fes: "usa", full: delMes };

  if (segon && nom && parseTabMonth(nom) === mes) {
    // Un mes que ya pasó no se crea: mirar atrás no escribe en la hoja de
    // nadie, y enseñar otro mes como si fuera este es peor que decir que no
    // está.
    if (mes >= avui || sempre) return { fes: "crea", full: nom };
    return { fes: "falta" };
  }

  const anterior = findLatestTabUpTo(tabs, mes);
  if (anterior) return { fes: "enrere", full: anterior };

  return { fes: "falta" };
}

/** Mensaje de error con la lista de pestañas, para que se vea qué hay. */
export function noTabFoundMessage(
  tabs: string[],
  month: string,
  /** La variable que fuerza la pestaña de ESE documento. */
  variable = "GOOGLE_SHEET_TAB",
): string {
  return (
    `No se ha encontrado ninguna pestaña para ${month} en el documento,\n` +
    "ni ninguna anterior de la que tirar.\n" +
    `Pestañas disponibles: ${tabs.map((t) => `"${t}"`).join(", ")}\n\n` +
    "Crea la pestaña de este mes con un nombre que lo incluya " +
    `(por ejemplo "Agost 2026" o "08/2026"), o define ${variable} ` +
    "con el nombre exacto de la pestaña que quieras usar."
  );
}
