/**
 * Diagnóstico de la conexión con Google Sheets.
 *
 *   npm run check
 *
 * Comprueba, por orden, cada eslabón de la cadena y se para en el primero
 * que falla explicando qué hacer. Está pensado para el momento de la puesta
 * en marcha, cuando lo único que sabes es que "no funciona".
 *
 * No importa nada de `lib/sheets/` porque esos módulos son solo de servidor,
 * pero sí reutiliza el mapeo de columnas real para que lo que aquí se ve sea
 * exactamente lo que la app va a ver.
 */

import { JWT } from "google-auth-library";
import {
  mapHeaders,
  canonicalHeader,
  COLUMNS,
  REQUIRED_COLUMNS,
  MANAGED_COLUMNS,
  type ColumnKey,
} from "../lib/sheet-schema.ts";
import { parseSheetDate, today } from "../lib/dates.ts";
import { filaDeTitols } from "../lib/sheet-rows.ts";
import {
  findMonthTab,
  findLatestTabUpTo,
  noTabFoundMessage,
} from "../lib/sheet-tab.ts";

const ok = (msg: string) => console.log(`\x1b[32m✓\x1b[0m ${msg}`);
const bad = (msg: string) => console.log(`\x1b[31m✗\x1b[0m ${msg}`);
const warn = (msg: string) => console.log(`\x1b[33m!\x1b[0m ${msg}`);
const dim = (msg: string) => console.log(`\x1b[2m  ${msg}\x1b[0m`);

function fail(message: string, hint?: string): never {
  bad(message);
  if (hint) {
    console.log();
    console.log(hint);
  }
  process.exit(1);
}

function columnLetter(index: number): string {
  let letter = "";
  let n = index;
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

// ── 1. Variables de entorno ───────────────────────────────────────────────

console.log("\nComprobando la conexión con Google Sheets\n");

const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
const rawKey = process.env.GOOGLE_PRIVATE_KEY;
const sheetId = process.env.GOOGLE_SHEET_ID;
// Sin definir = la pestaña del mes en curso, que se resuelve más abajo con
// la lista real de pestañas del documento.
const configuredTab = process.env.GOOGLE_SHEET_TAB?.trim() || null;

const missing = [
  ["GOOGLE_SERVICE_ACCOUNT_EMAIL", email],
  ["GOOGLE_PRIVATE_KEY", rawKey],
  ["GOOGLE_SHEET_ID", sheetId],
].filter(([, value]) => !value);

if (missing.length > 0) {
  fail(
    `Faltan variables en .env.local: ${missing.map(([name]) => name).join(", ")}`,
    "Copia .env.example a .env.local y rellénalo.",
  );
}

const timezone = process.env.BUSINESS_TIMEZONE || "Europe/Madrid";

ok("Variables de entorno de Google presentes");
dim(`cuenta de servicio: ${email}`);

// ── 1b. El resto de variables ─────────────────────────────────────────────
//
// No hacen falta para hablar con el Sheet, así que aquí solo se avisa: el
// diagnóstico de la hoja sigue siendo útil aunque falten. Pero sin ellas la
// app no arranca, y descubrirlo aquí es mucho mejor que en un 500.

console.log("\nResto de configuración:");

const depot = process.env.DEPOT_ADDRESS?.trim();
if (!depot) {
  warn("DEPOT_ADDRESS  → falta. Es de dónde sale el transportista; sin ella");
  dim("la app no puede calcular la ruta y falla al generar el manifiesto.");
} else {
  ok(`DEPOT_ADDRESS  → ${depot}`);
  dim("Compruébala en Google Maps: si Maps duda, la app también.");
}

const secret = process.env.SESSION_SECRET ?? "";
if (!secret) {
  warn("SESSION_SECRET → falta. Firma la cookie de sesión.");
  dim('Genera uno:  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"');
} else if (secret.length < 32) {
  warn(`SESSION_SECRET → solo ${secret.length} caracteres, hacen falta 32 o más`);
} else {
  ok(`SESSION_SECRET → ${secret.length} caracteres`);
}

const driversRaw = process.env.DRIVERS?.trim();
if (!driversRaw) {
  warn("DRIVERS        → falta. Sin transportistas dados de alta no se");
  dim('puede entrar. Formato: DRIVERS="sergi:4821:Sergi Pons"');
} else {
  // Mismas reglas que parseDrivers en lib/env.ts, que no se puede importar
  // aquí porque ese módulo es solo de servidor.
  const entries = driversRaw.split(",").map((e) => e.trim()).filter(Boolean);
  const broken = entries.filter((entry) => {
    const [id, pin] = entry.split(":").map((part) => part.trim());
    return !id || !pin;
  });

  if (broken.length > 0) {
    bad(`DRIVERS        → entrada(s) mal formada(s): ${broken.join(", ")}`);
    dim("El formato es codigo:pin o codigo:pin:nombre, separados por comas.");
  } else {
    const codes = entries.map((e) => e.split(":")[0].trim().toLowerCase());
    ok(`DRIVERS        → ${codes.length} transportista(s): ${codes.join(", ")}`);
  }
}

const privateKey = rawKey!.replace(/\\n/g, "\n");
if (!privateKey.includes("BEGIN PRIVATE KEY")) {
  fail(
    "GOOGLE_PRIVATE_KEY no parece una clave privada",
    'Debe empezar por "-----BEGIN PRIVATE KEY-----". Cópiala del campo\n' +
      '"private_key" del JSON de la cuenta de servicio, entre comillas dobles\n' +
      "y dejando los \\n tal cual aparecen.",
  );
}

// ── 1 bis. Claves repetidas en .env.local ─────────────────────────────────
/*
  Una variable escrita dos veces no da error en ninguna parte: gana la
  última y la primera se ignora en silencio. Con dos GOOGLE_PRIVATE_KEY
  distintas eso significa estar usando una clave que no es la que crees, y
  el fallo aparece mucho después y en otro sitio — un 403 al abrir un
  documento que sí está compartido, por ejemplo.
*/
try {
  const { readFileSync } = await import("node:fs");
  const contenido = readFileSync(".env.local", "utf8");
  const cuentas = new Map<string, number>();
  for (const linea of contenido.split("\n")) {
    const nombre = linea.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=/)?.[1];
    if (nombre) cuentas.set(nombre, (cuentas.get(nombre) ?? 0) + 1);
  }
  const repetidas = [...cuentas].filter(([, n]) => n > 1);
  if (repetidas.length > 0) {
    for (const [nombre, n] of repetidas) {
      warn(`${nombre} está ${n} veces en .env.local`);
    }
    dim("Gana la última y la primera se ignora sin avisar. Borra las que");
    dim("sobren: si son valores distintos, estás usando uno que no esperas.");
  }
} catch {
  // Sin .env.local (producción, o variables puestas a mano): nada que mirar.
}

// ── 2. Autenticación ──────────────────────────────────────────────────────

const client = new JWT({
  email,
  key: privateKey,
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

let token: string;
try {
  const result = await client.getAccessToken();
  if (!result.token) throw new Error("sin token");
  token = result.token;
  ok("Google acepta las credenciales");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  // Los dos fallos habituales dan el mismo código pero se arreglan de forma
  // distinta, así que conviene distinguirlos.
  const hint = message.includes("account not found")
    ? `No existe ninguna cuenta de servicio con ese email:\n\n    ${email}\n\n` +
      "Cópialo del campo \"client_email\" del JSON que te descargaste de\n" +
      "Google Cloud, sin espacios ni caracteres de más."
    : message.includes("invalid_grant") || message.includes("Invalid JWT")
      ? "Causa habitual: los saltos de línea de la clave privada.\n" +
        "En .env.local la clave va en UNA sola línea, entre comillas dobles,\n" +
        "con los \\n literales — no con saltos de línea reales."
      : "Revisa GOOGLE_SERVICE_ACCOUNT_EMAIL y GOOGLE_PRIVATE_KEY en .env.local.";

  fail(`Google ha rechazado las credenciales: ${message}`, hint);
}

const api = async (path: string, doc: string = sheetId!) => {
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${doc}${path}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return { status: response.status, body: await response.text() };
};

/**
 * ¿Se puede ESCRIBIR en ese documento?
 *
 * Leer y escribir son permisos distintos, y compartir como Lector en vez de
 * como Editor es el descuido más fácil de cometer: todo parece bien hasta
 * que marcas la primera entrega y sale "no se ha podido escribir".
 *
 * Escribe una celda con su propio valor, así que no cambia nada.
 */
const puedeEscribir = async (doc: string, rango: string) => {
  const leido = await api(`/values/${encodeURIComponent(rango)}`, doc);
  if (leido.status !== 200) return { ok: false, detalle: `al leer: ${leido.status}` };
  const valores = (JSON.parse(leido.body) as { values?: unknown[][] }).values ?? [[""]];

  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${doc}/values/${encodeURIComponent(rango)}` +
      `?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ values: valores.length > 0 ? valores : [[""]] }),
    },
  );
  if (response.ok) return { ok: true, detalle: "" };
  const cuerpo = await response.text();
  return { ok: false, detalle: `${response.status} ${cuerpo.slice(0, 160)}` };
};

// ── 3. Acceso al documento ────────────────────────────────────────────────

const meta = await api("?fields=properties.title,sheets.properties.title");

if (meta.status === 403) {
  fail(
    "El documento existe, pero la cuenta de servicio no tiene acceso",
    `Abre el Sheet → botón Compartir → añade este email como EDITOR:\n\n    ${email}\n\n` +
      'Google avisará de que no puede notificar a esa dirección. Es normal:\n es un robot, no una persona.',
  );
}
if (meta.status === 404) {
  fail(
    "No existe ningún documento con ese GOOGLE_SHEET_ID",
    "El ID es el trozo de la URL entre /d/ y /edit:\n" +
      "docs.google.com/spreadsheets/d/ESTO_ES_EL_ID/edit",
  );
}
if (meta.status !== 200) {
  fail(`Google respondió ${meta.status}: ${meta.body.slice(0, 300)}`);
}

const info = JSON.parse(meta.body) as {
  properties: { title: string };
  sheets: { properties: { title: string } }[];
};
const tabs = info.sheets.map((s) => s.properties.title);

ok(`Acceso al documento "${info.properties.title}"`);

// ── 4. La pestaña ─────────────────────────────────────────────────────────

let tab: string;

if (configuredTab) {
  if (!tabs.includes(configuredTab)) {
    fail(
      `El documento no tiene ninguna pestaña llamada "${configuredTab}"`,
      `Pestañas disponibles: ${tabs.map((t) => `"${t}"`).join(", ")}\n\n` +
        "Ajusta GOOGLE_SHEET_TAB en .env.local con el nombre exacto,\n" +
        "o quita la variable para que la app busque sola la del mes.",
    );
  }
  tab = configuredTab;
  ok(`Pestaña "${tab}" (fijada en GOOGLE_SHEET_TAB)`);
} else {
  const month = today(timezone).slice(0, 7);
  const detected = findMonthTab(tabs, month);

  if (detected) {
    tab = detected;
    ok(`Pestaña "${tab}" detectada automáticamente para ${month}`);
    dim("GOOGLE_SHEET_TAB no está definida: se busca la del mes cada vez.");
  } else {
    const fallback = findLatestTabUpTo(tabs, month);
    if (!fallback) {
      fail(
        `No hay ninguna pestaña que corresponda al mes en curso (${month})`,
        noTabFoundMessage(tabs, month),
      );
    }
    tab = fallback;
    warn(`No existe la pestaña de ${month}: se usará "${tab}", la más reciente`);
    dim("Los pedidos de hoy no aparecerán hasta que crees la pestaña del mes.");
    dim("En cuanto la crees, la app la coge sola: no hay que redesplegar.");
  }
}

// ── 5. Las columnas ───────────────────────────────────────────────────────

const values = await api(
  `/values/${encodeURIComponent(`${tab}!A1:ZZ`)}` +
    `?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
);
if (values.status !== 200) {
  fail(`No se han podido leer los datos: ${values.body.slice(0, 300)}`);
}

const rows = (JSON.parse(values.body).values ?? []) as unknown[][];
if (rows.length === 0) {
  fail(`La pestaña "${tab}" está vacía. La fila 1 debe tener las cabeceras.`);
}

const filaTitols = Math.max(0, filaDeTitols(rows));
const headerRow = rows[filaTitols].map((c) => String(c ?? ""));
const headerMap = mapHeaders(headerRow);

console.log(`\nCabeceras encontradas en la fila ${filaTitols + 1}:`);
dim(headerRow.map((h, i) => `${columnLetter(i)}="${h}"`).join("  "));

console.log(`\nColumnas que la app necesita:`);
let missingRequired = 0;
for (const key of Object.keys(COLUMNS) as ColumnKey[]) {
  const index = headerMap[key];
  const label = canonicalHeader(key).padEnd(16);
  const required = REQUIRED_COLUMNS.includes(key);

  if (index !== undefined) {
    ok(`${label} → columna ${columnLetter(index)}  ("${headerRow[index]}")`);
  } else if (required) {
    bad(`${label} → NO ENCONTRADA  (obligatoria)`);
    missingRequired++;
  } else if (key === "date") {
    warn(`${label} → no existe: es informativa, no decide qué se enseña`);
  } else if (key === "driverId") {
    warn(`${label} → no existe: un solo transportista, verá todos los pedidos`);
  } else if (key === "city") {
    warn(`${label} → no existe: se geocodifica solo con la dirección`);
  } else if (MANAGED_COLUMNS.includes(key)) {
    warn(`${label} → no existe, la app la creará sola`);
  } else {
    warn(`${label} → no existe (opcional, no se mostrará)`);
  }
}

if (missingRequired > 0) {
  console.log();
  fail(
    `Faltan ${missingRequired} columna(s) obligatoria(s)`,
    "O bien las añades al Sheet, o bien añades el nombre que usas tú a la\n" +
      "lista de alias correspondiente en lib/sheet-schema.ts",
  );
}

// ── 6. Datos de muestra ───────────────────────────────────────────────────

const dataRows = rows.slice(filaTitols + 1).filter((r) => r.some((c) => String(c ?? "") !== ""));
console.log(`\n${dataRows.length} fila(s) de datos.`);

const cell = (row: unknown[], key: ColumnKey) => {
  const i = headerMap[key];
  return i === undefined ? "" : String(row[i] ?? "");
};

const badDates = dataRows.filter(
  (row) => parseSheetDate(headerMap.date !== undefined ? row[headerMap.date] : null) === null,
);
if (badDates.length > 0) {
  warn(`${badDates.length} fila(s) sin fecha legible`);
  dim("No pasa nada: la fecha es informativa y esas filas se enseñan igual.");
}

// Lo que de verdad determina qué ve el transportista.
const porEstado = new Map<string, number>();
for (const row of dataRows) {
  const raw = cell(row, "status") || "(vacía)";
  porEstado.set(raw, (porEstado.get(raw) ?? 0) + 1);
}
console.log(`\nEstados en la columna "${canonicalHeader("status")}":`);
for (const [estado, n] of [...porEstado].sort((a, b) => b[1] - a[1])) {
  dim(`${String(n).padStart(4)}  ${estado}`);
}
dim("Al transportista se le enseña todo lo que NO esté entregado.");

if (headerMap.driverId === undefined) {
  console.log(`\nSin columna de transportista:`);
  dim("quien entre verá todos los pedidos del día, sin filtrar.");
  dim(
    `Para repartir entre varios, añade una columna "${canonicalHeader("driverId")}"\n` +
      "  con el código de cada uno; el filtro se activará solo.",
  );
} else {
  const drivers = new Set(
    dataRows.map((r) => cell(r, "driverId").toLowerCase()).filter(Boolean),
  );
  if (drivers.size > 0) {
    console.log(`\nTransportistas en la columna "${canonicalHeader("driverId")}":`);
    dim([...drivers].map((d) => `"${d}"`).join(", "));
    dim("Estos códigos deben coincidir con los de DRIVERS en .env.local");
  }
}

if (dataRows.length > 0) {
  const sample = dataRows[0];
  // La dirección que se geocodifica es calle + municipio, igual que en
  // lib/sheets/: verla montada evita sorpresas con las coordenadas.
  const fullAddress = [cell(sample, "address"), cell(sample, "city")]
    .filter(Boolean)
    .join(", ");
  console.log(`\nPrimera fila, tal y como la va a leer la app:`);
  dim(`id:            ${cell(sample, "id")}`);
  if (headerMap.driverId !== undefined) {
    dim(`transportista: ${cell(sample, "driverId")}`);
  }
  dim(
    `fecha:         ${parseSheetDate(headerMap.date !== undefined ? sample[headerMap.date] : null) ?? "(ilegible)"}`,
  );
  dim(`dirección:     ${fullAddress}`);
  dim(`prioridad:     ${cell(sample, "priority") || "(vacía)"}`);
}

// ── 7. El documento privado: facturas e importes ──────────────────────────

/*
  El dinero no va en el documento de arriba, que lo comparte la empresa:
  Google Sheets no sabe ocultar una pestaña a quien tiene acceso al archivo,
  así que las facturas y lo que se cobra por cada porte viven en otro
  documento. Aquí se comprueba que ese otro documento está en condiciones, y
  que en la hoja de repartos no queden importes a la vista.
*/

const facturasId = process.env.GOOGLE_SHEET_ID_FACTURAS?.trim();
/** Si el dinero no tiene dónde guardarse, el resumen final no puede decir
 *  que todo está correcto: se factura y se cobra desde aquí. */
let faltaPrivado = false;

console.log(`\nDocumento privado (facturas e importes):`);

if (!facturasId) {
  faltaPrivado = true;
  warn("GOOGLE_SHEET_ID_FACTURAS sin definir");
  dim("Sin ella no se puede facturar, y una entrega con importe se queda");
  dim("pendiente de subir: el precio no tiene dónde guardarse.");
  dim("Crea un documento aparte, compártelo como EDITOR con la cuenta de");
  dim(`servicio (${email}) y pon su ID en .env.local.`);
} else if (facturasId === sheetId) {
  faltaPrivado = true;
  bad("GOOGLE_SHEET_ID_FACTURAS apunta al MISMO documento que ve la empresa");
  dim("Esconder la pestaña no vale: quien tiene acceso al documento la puede");
  dim("volver a enseñar. Tiene que ser otro archivo.");
} else {
  const metaFacturas = await api("?fields=properties.title", facturasId);
  if (metaFacturas.status === 403 || metaFacturas.status === 404) {
    faltaPrivado = true;
    bad(`No se puede abrir el documento privado (Google respondió ${metaFacturas.status})`);
    dim(`Compártelo como EDITOR con ${email}, y comprueba que el ID es solo`);
    dim("el trozo de la URL entre /d/ y /edit.");
  } else if (metaFacturas.status !== 200) {
    faltaPrivado = true;
    bad(`Google respondió ${metaFacturas.status}: ${metaFacturas.body.slice(0, 200)}`);
  } else {
    const titulo = (JSON.parse(metaFacturas.body) as { properties: { title: string } })
      .properties.title;
    ok(`Acceso al documento "${titulo}"`);

    // Leer no basta: la app crea pestañas y añade filas ahí.
    const escritura = await puedeEscribir(facturasId, "A1");
    if (escritura.ok) {
      ok("Permiso de escritura en el documento privado");
      dim('Las pestañas "Factures" e "Imports" se crean solas al hacer falta.');
    } else {
      faltaPrivado = true;
      bad(`No se puede escribir en el documento privado (${escritura.detalle})`);
      dim("Compartido como Lector, seguramente. Ábrelo → Compartir → y");
      dim(`ponle permiso de \x1b[1mEditor\x1b[0m a:\n\n    ${email}\n`);
      dim("Sin escritura, la app lee los pedidos pero no puede guardar ni un");
      dim("importe ni una factura.");
    }
  }
}

// Lo que ya estuviera escrito en la columna de importes no lo borra nadie:
// la app ha dejado de escribir ahí, pero la empresa lo sigue viendo.
if (headerMap.price !== undefined) {
  const conImporte = dataRows.filter((r) => cell(r, "price").trim() !== "").length;
  if (conImporte > 0) {
    // "Con algo escrito" y no "importes": en la hoja real había celdas de
    // esta columna con formato de fecha dentro. Quién es dinero y quién no
    // lo decide `migrar:imports`, que sí mira el formato de cada celda.
    warn(`La columna "${headerRow[headerMap.price]}" tiene ${conImporte} celda(s) con algo escrito`);
    dim(`Son las de la pestaña "${tab}"; puede haberlas en otras.`);
    dim("La app ya no escribe ahí, pero lo que quede lo sigue viendo la");
    dim("empresa. Para mudarlo al documento privado:  npm run migrar:imports");
  }
}

console.log(
  faltaPrivado
    ? `\n\x1b[33mLa app puede leer tu Google Sheet, pero el dinero no tiene dónde` +
        ` guardarse: repasa el documento privado de arriba.\x1b[0m\n`
    : `\n\x1b[32mTodo correcto. La app puede leer tu Google Sheet.\x1b[0m\n`,
);
