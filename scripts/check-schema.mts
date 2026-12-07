/**
 * Comprobación del mapeo de columnas y de la elección de pestaña.
 *
 *   npm run check:schema
 *
 * Son las dos decisiones que se toman ANTES de leer un solo pedido: de qué
 * pestaña se lee y qué columna es cuál. Si se equivocan, la app no falla:
 * enseña la ruta del mes pasado, o pone la dirección donde va el cliente.
 */

import assert from "node:assert/strict";
import {
  canonicalHeader,
  mapHeaders,
  normalizeHeader,
  REQUIRED_COLUMNS,
  COLUMNS,
} from "../lib/sheet-schema.ts";
import {
  capcaleraPerFullBuit,
  findLatestTabUpTo,
  findMonthTab,
  fullsDelSelector,
  parseTabMonth,
  pestanyaACrear,
  planDelFull,
  seguentFull,
  esPotCrear,
  mesSeguent,
  sheetIdFrom,
} from "../lib/sheet-tab.ts";

// ── Normalización de cabeceras ───────────────────────────────────────────
{
  // Todo esto tiene que ser la misma columna.
  const iguales = ["Nº Albarán", "n albaran", "N_ALBARAN", "  Nº  ALBARAN  "];
  const claves = new Set(iguales.map(normalizeHeader));
  assert.equal(claves.size, 1, "cabeceras equivalentes dan claves distintas");

  assert.equal(normalizeHeader("Adreça"), "adreca");
  assert.equal(normalizeHeader("Població"), "poblacio");
  assert.equal(normalizeHeader("Estat de l'entrega"), "estatdelentrega");
}

// ── Ningún alias puede valer para dos columnas ───────────────────────────
// Es el fallo que rompería la hoja en silencio: dos columnas peleándose por
// la misma cabecera, y cuál gana depende del orden del objeto.
{
  const vistos = new Map<string, string>();
  for (const [columna, alias] of Object.entries(COLUMNS)) {
    for (const a of alias) {
      const clave = normalizeHeader(a);
      // "Data entrega" es de `date` y de `deliveredAt` a propósito: es la
      // misma celda, la fecha prevista que se sobrescribe al entregar.
      const permitido = new Set(["date", "deliveredAt"]);
      const previo = vistos.get(clave);
      // Dos alias de la MISMA columna que se normalizan igual ("Nº Comanda"
      // y "N Comanda") solo son redundancia, no un choque.
      if (previo && previo !== columna && !(permitido.has(previo) && permitido.has(columna))) {
        assert.fail(`"${a}" vale para "${previo}" y para "${columna}"`);
      }
      vistos.set(clave, columna);
    }
  }
}

// ── La hoja real de la oficina ───────────────────────────────────────────
{
  const cabecera = [
    "Data", "Nº Comanda", "Client", "Adreça", "Població", "Telèfon",
    "Mides", "Comentaris/Observacions", "Estat de l'entrega", "Import",
  ];
  const mapa = mapHeaders(cabecera);

  assert.equal(mapa.creationDate, 0);
  assert.equal(mapa.id, 1);
  assert.equal(mapa.customer, 2);
  assert.equal(mapa.address, 3);
  assert.equal(mapa.city, 4);
  assert.equal(mapa.phone, 5);
  assert.equal(mapa.measures, 6);
  assert.equal(mapa.notes, 7);
  assert.equal(mapa.status, 8);
  assert.equal(mapa.price, 9);

  for (const obligatoria of REQUIRED_COLUMNS) {
    assert.notEqual(mapa[obligatoria], undefined, `falta la columna ${obligatoria}`);
  }
}

// ── En castellano y con otro orden, lo mismo ─────────────────────────────
{
  const mapa = mapHeaders(["Direccion", "ID Pedido", "Estado", "Importe"]);
  assert.equal(mapa.address, 0);
  assert.equal(mapa.id, 1);
  assert.equal(mapa.status, 2);
  assert.equal(mapa.price, 3);
}

// ── Lo que no está, no está ──────────────────────────────────────────────
{
  const mapa = mapHeaders(["ID", "Direccion"]);
  assert.equal(mapa.phone, undefined);
  assert.equal(mapa.driverId, undefined);
  // Una columna vacía en la cabecera no puede casar con nada.
  assert.equal(mapHeaders(["", "  "]).id, undefined);
}

{
  assert.equal(canonicalHeader("status"), "Estat de l'entrega");
  assert.equal(canonicalHeader("lat"), "_lat");
}

// ── De qué mes es una pestaña ────────────────────────────────────────────
{
  assert.equal(parseTabMonth("Octubre 2024"), "2024-10");
  assert.equal(parseTabMonth("OCT 25"), "2025-10");
  assert.equal(parseTabMonth("Març 2026"), "2026-03");
  assert.equal(parseTabMonth("desembre 26"), "2026-12");
  assert.equal(parseTabMonth("2024-10"), "2024-10");
  assert.equal(parseTabMonth("102024"), "2024-10");
  assert.equal(parseTabMonth("202410"), "2024-10");

  // Sin año no se puede situar: en un documento de dos años es ambiguo.
  assert.equal(parseTabMonth("Octubre"), null);
  // Y lo que no es un mes, no lo es.
  assert.equal(parseTabMonth("Factures"), null);
  assert.equal(parseTabMonth("Resum"), null);
  assert.equal(parseTabMonth("Hoja 21"), null);
}

// ── "marc" no puede resolverse por la abreviatura de otro mes ────────────
{
  assert.equal(parseTabMonth("Marc 2026"), "2026-03");
  assert.equal(parseTabMonth("Maig 2026"), "2026-05");
  assert.equal(parseTabMonth("Juny 2026"), "2026-06");
  assert.equal(parseTabMonth("Juliol 2026"), "2026-07");
}

// ── Elegir la pestaña del mes ────────────────────────────────────────────
{
  const tabs = ["Resum", "JUNY 26", "JUL 26", "Agost 2026", "Factures"];
  assert.equal(findMonthTab(tabs, "2026-08"), "Agost 2026");
  assert.equal(findMonthTab(tabs, "2026-07"), "JUL 26");

  // Un mes que no está no se adivina.
  assert.equal(findMonthTab(tabs, "2026-09"), null);
}

// ── Un mes del año equivocado no vale ────────────────────────────────────
// "Agost 2025" no puede servir para agosto de 2026 por mucho que comparta
// el nombre del mes.
{
  assert.equal(findMonthTab(["Agost 2025"], "2026-08"), null);
}

// ── Con ambigüedad, mejor fallar que acertar por suerte ──────────────────
{
  assert.equal(findMonthTab(["Octubre", "Octubre bis"], "2024-10"), null);
  // Uno solo sin año sí se acepta: no hay con qué confundirlo.
  assert.equal(findMonthTab(["Octubre", "Resum"], "2024-10"), "Octubre");
}

// ── La red de seguridad del día 1 ────────────────────────────────────────
// Si aún no existe la pestaña del mes nuevo, se sigue con la última: más
// vale la hoja de julio sin pedidos de hoy que la app muerta.
{
  const tabs = ["MAI 26", "JUNY 26", "JUL 26"];
  assert.equal(findLatestTabUpTo(tabs, "2026-08"), "JUL 26");
  assert.equal(findLatestTabUpTo(tabs, "2026-06"), "JUNY 26");

  // Nunca una posterior: leer agosto en junio enseñaría pedidos del futuro.
  assert.equal(findLatestTabUpTo(["AGO 26"], "2026-06"), null);
  // Y el orden dentro del documento da igual.
  assert.equal(findLatestTabUpTo(["JUL 26", "MAI 26", "JUNY 26"], "2026-08"), "JUL 26");
  assert.equal(findLatestTabUpTo(["Resum", "Factures"], "2026-08"), null);
}

// ── Qué fulls salen en el selector ───────────────────────────────────────
// Mandaba el orden del documento: con "DIC 26" colocada antes que trece
// meses viejos, el recorte a doce la dejaba fuera y no se podía elegir.
{
  const vells = [
    "NOV 25", "DIC 25", "GEN 26", "FEB 26", "MAR 26", "ABR 26",
    "MAI 26", "JUNY 26", "JUL 26", "AGO 26", "SET 26", "OCT 26", "NOV 26",
  ];
  const fulls = fullsDelSelector(["DIC 26", ...vells], "2026-12");
  assert.equal(fulls.length, 12);
  assert.equal(fulls.at(-1), "DIC 26");
  // Del más viejo al más nuevo, que es lo que el menú da la vuelta.
  assert.deepEqual(fulls.slice(0, 2), ["GEN 26", "FEB 26"]);

  // Una pestaña que no es un mes al final del documento no se come el sitio
  // del mes en curso, ni sale: los meses sin año de 2025 de la oficina
  // llenaban la rejilla de fulls que nadie busca.
  const ambResum = fullsDelSelector(["MARÇ", "ABRIL", ...vells, "DIC 26", "Resum"], "2026-12");
  assert.equal(ambResum.length, 12);
  assert.equal(ambResum.at(-1), "DIC 26");
  assert.ok(!ambResum.includes("Resum"));
  assert.ok(!ambResum.includes("MARÇ"));

  // Los meses ya creados por delante también salen: son a los que se pasan
  // las comandas del mes que viene.
  assert.deepEqual(fullsDelSelector(["NOV 26", "GEN 27", "DIC 26"], "2026-12"), [
    "NOV 26",
    "DIC 26",
    "GEN 27",
  ]);

  // Un documento sin meses se queda como está.
  assert.deepEqual(fullsDelSelector(["Comandes"], "2026-12"), ["Comandes"]);
}

// ── El mes que crea el botón del menú ────────────────────────────────────
// Con las pestañas de verdad de la oficina: el nombre sale de cómo escribió
// ese mismo mes la última vez, no de una tabla fija.
{
  const oficina = [
    "OCT 24", "NOV 24", "DES 24", "GEN 24", "FEB 24", "MARÇ", "ABRIL", "MAIG", "JUNY",
    "JUL 24", "AGO 24", "SET 25", "OCT 25", "NOV 25", "DES 25", "GEN 26", "FEB 26",
    "MAR 26", "ABR 26", "MAI 26", "JUNY 26", "JUL 26", "SET 26", "OCT 26", "NOV 26", "DIC 26",
  ];
  assert.deepEqual(seguentFull(oficina), { nom: "GEN 27", de: "DIC 26" });
  // Y el de después, el mismo estilo ("JUNY", no "JUN").
  assert.deepEqual(seguentFull([...oficina, "GEN 27", "FEB 27", "MAR 27", "ABR 27", "MAI 27"]), {
    nom: "JUNY 27",
    de: "MAI 27",
  });
  // Diciembre: como lo escribió la última vez (DIC 26), no como la penúltima.
  assert.equal(seguentFull([...oficina.slice(0, -1), "NOV 27"])?.nom, "DES 27");
  assert.equal(seguentFull(["NOV 26", "DIC 26", "NOV 27"])?.nom, "DIC 27");
  // Con el año de cuatro cifras se queda de cuatro.
  assert.deepEqual(seguentFull(["Novembre 2025", "Octubre 2026"]), { nom: "Novembre 2026", de: "Octubre 2026" });
  // Manda el mes del nombre, no dónde esté la pestaña.
  assert.equal(seguentFull(["DIC 26", "NOV 26", "OCT 26"])?.de, "DIC 26");
  // Una copia no da nombre a nada.
  assert.equal(seguentFull(["Copia de GEN 26", "DIC 26"])?.nom, "GEN 27");
  // Un mes que la oficina no ha escrito nunca: la abreviatura de siempre.
  assert.deepEqual(seguentFull(["Octubre 2026"]), { nom: "NOV 26", de: "Octubre 2026" });
  // Sin ningún mes, no hay de dónde copiar.
  assert.equal(seguentFull(["Resum", "Factures"]), null);

  // Hasta el mes que viene y no más.
  assert.equal(mesSeguent("2026-12"), "2027-01");
  assert.equal(mesSeguent("2026-09"), "2026-10");
  assert.equal(esPotCrear("GEN 27", "2026-12"), true);
  assert.equal(esPotCrear("FEB 27", "2026-12"), false, "recién creado enero, febrero aún no");
  assert.equal(esPotCrear("NOV 26", "2026-12"), true, "un mes atrasado sí");
  assert.equal(esPotCrear("Resum", "2026-12"), false);
}

// ── La cabecera de un full en blanco ─────────────────────────────────────
{
  const tabs = ["OCT 26", "NOV 26", "DIC 26", "Resum"];
  assert.equal(capcaleraPerFullBuit(tabs, "DIC 26"), "NOV 26");
  // Nunca de sí mismo, ni de un mes posterior.
  assert.equal(capcaleraPerFullBuit(["DIC 26", "GEN 27"], "DIC 26"), null);
  // Una pestaña que no dice de qué mes es no se rellena.
  assert.equal(capcaleraPerFullBuit(tabs, "Resum"), null);
}

// ── El mes que le falta al segundo documento ─────────────────────────────
// Estás en SET 26 y creas una comanda de la otra empresa: si su hoja no
// tiene septiembre, se crea con el mismo nombre.
{
  // Hoja recién estrenada: se copia la cabecera del full de siempre.
  assert.deepEqual(pestanyaACrear(["Full 1"], "SET 26"), { titol: "SET 26", cabeceraDe: null });
  // Con meses suyos, la cabecera de su último: que sus pestañas se parezcan.
  assert.deepEqual(pestanyaACrear(["JUL 26", "AGO 26"], "SET 26"), {
    titol: "SET 26",
    cabeceraDe: "AGO 26",
  });
  // Ya tiene septiembre, se llame como se llame: no se duplica.
  assert.equal(pestanyaACrear(["Setembre 2026"], "SET 26"), null, "ha creado un mes que ya estaba");
  // Un full que no es un mes no se copia a ningún sitio.
  assert.equal(pestanyaACrear([], "Resum"), null);
}

// ── El ID de la hoja, venga como venga ───────────────────────────────────
// Lo que uno tiene en el portapapeles al configurar esto es la URL entera,
// no el trozo de en medio. Pegarla dejaba a la app pidiéndole a Google un
// documento inexistente, y el 404 no dice en ningún sitio que sea por eso.
{
  const ID = "1YTUUDabc_XYZ-123taRw";

  // Ya es el ID.
  assert.equal(sheetIdFrom(ID), ID);
  assert.equal(sheetIdFrom(`  ${ID}  `), ID, "los espacios de un copia-pega");

  // La URL, tal y como sale del navegador.
  assert.equal(sheetIdFrom(`https://docs.google.com/spreadsheets/d/${ID}/edit`), ID);
  assert.equal(sheetIdFrom(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`), ID);
  assert.equal(sheetIdFrom(`https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing`), ID);
  assert.equal(sheetIdFrom(`https://docs.google.com/spreadsheets/d/${ID}`), ID);
  // Con el enlace "Compartir", que mete /u/0/ por el medio.
  assert.equal(sheetIdFrom(`https://docs.google.com/spreadsheets/u/0/d/${ID}/edit`), ID);

  // Lo que no parece una URL se devuelve tal cual: si no vale, que lo diga
  // Google, que es quien sabe.
  assert.equal(sheetIdFrom("esto-no-es-nada"), "esto-no-es-nada");
  assert.equal(sheetIdFrom(""), "");
}

// ── Dos campos no pueden llamarse igual ─────────────────────────────────
//
// Las cabeceras se comparan sin acentos, sin espacios y sin signos, así que
// nombres que a la vista son distintos acaban siendo la misma palabra:
// "_adreca" y "Adreça" son "adreca" los dos. Cuando eso pasa, el segundo
// campo lee la columna del primero y nadie se entera — la app no falla,
// enseña otra cosa.
//
// La única pareja que comparte columna a propósito es `date` y
// `deliveredAt`: el día y la hora de la entrega van en la misma celda.
{
  const compartidas = new Set(["date", "deliveredAt"]);
  const vistos = new Map<string, string>();

  for (const [clau, alies] of Object.entries(COLUMNS) as [string, readonly string[]][]) {
    for (const alias of alies) {
      const normalitzat = normalizeHeader(alias);
      const abans = vistos.get(normalitzat);
      if (abans === undefined) {
        vistos.set(normalitzat, clau);
        continue;
      }
      if (abans === clau) continue;
      assert.ok(
        compartidas.has(abans) && compartidas.has(clau),
        `"${alias}" vale para "${abans}" y para "${clau}" a la vez: uno de los dos leerá la columna del otro`,
      );
    }
  }
}

// ── Qué full se mira, y si hay que crearlo ───────────────────────────────
// Aquí está lo que ha fallado dos veces: el mes que se lee tiene que ser el
// mismo que se escribe. Cuando no lo es, una comanda se apunta en un mes y se
// busca en otro, y nadie se entera hasta que la echa de menos.
{
  const DOC1 = ["JUL 26", "AGO 26", "SET 26", "OCT 26"];

  // El mes está: se usa, se llame como se llame en cada documento.
  assert.deepEqual(
    planDelFull({ tabs: DOC1, mes: "2026-10", nom: "OCT 26", avui: "2026-10", segon: false }),
    { fes: "usa", full: "OCT 26" },
  );
  assert.deepEqual(
    planDelFull({
      tabs: ["Setembre 2026", "Octubre 2026"],
      mes: "2026-10",
      nom: "OCT 26",
      avui: "2026-10",
      segon: true,
    }),
    { fes: "usa", full: "Octubre 2026" },
    "la otra empresa nombra sus meses como quiere: no se duplica ninguno",
  );

  // La oficina estrena octubre y la otra empresa todavía no lo tiene: se le
  // crea, con el nombre del documento de siempre. Antes esperaba a que
  // alguien apuntara la primera comanda, y hasta entonces su bossa enseñaba
  // septiembre mientras la pantalla decía octubre.
  assert.deepEqual(
    planDelFull({
      tabs: ["AGO 26", "SET 26"],
      mes: "2026-10",
      nom: "OCT 26",
      avui: "2026-10",
      segon: true,
    }),
    { fes: "crea", full: "OCT 26" },
  );

  // Y su hoja recién estrenada, sin ningún mes, también.
  assert.deepEqual(
    planDelFull({ tabs: ["Full 1"], mes: "2026-10", nom: "OCT 26", avui: "2026-10", segon: true }),
    { fes: "crea", full: "OCT 26" },
  );

  // En la hoja de un cliente el mes que se mira se crea siempre, pasado o no,
  // tenga ya otros meses o esté en blanco.
  for (const tabs of [["Full 1"], ["AGO 26", "SET 26"]]) {
    assert.deepEqual(
      planDelFull({ tabs, mes: "2026-07", nom: "JUL 26", avui: "2026-11", segon: true, sempre: true }),
      { fes: "crea", full: "JUL 26" },
    );
  }

  // Un mes que ya pasó NO se crea: mirar atrás no escribe en la hoja de
  // nadie. Y tampoco se enseña otro mes en su lugar, que es lo que hacía.
  assert.deepEqual(
    planDelFull({ tabs: ["AGO 26"], mes: "2026-07", nom: "JUL 26", avui: "2026-10", segon: true }),
    { fes: "falta" },
  );

  // El documento de la oficina es el que manda el mes: ahí no se crea nada y
  // se tira del último que haya. Es lo de siempre y sigue igual.
  assert.deepEqual(
    planDelFull({
      tabs: ["AGO 26", "SET 26"],
      mes: "2026-10",
      nom: "OCT 26",
      avui: "2026-10",
      segon: false,
    }),
    { fes: "enrere", full: "SET 26" },
  );

  // Una pestaña forzada que no dice de qué mes es: no hay nada que crear, se
  // tira de lo que haya.
  assert.deepEqual(
    planDelFull({ tabs: ["SET 26"], mes: "2026-10", nom: "Comandes", avui: "2026-10", segon: true }),
    { fes: "enrere", full: "SET 26" },
  );

  // Y sin nada de nada, se dice.
  assert.deepEqual(
    planDelFull({ tabs: ["Resum"], mes: "2026-10", nom: null, avui: "2026-10", segon: false }),
    { fes: "falta" },
  );
}

console.log("✓ lib/sheet-schema.ts + lib/sheet-tab.ts — columnas, pestañas e IDs");
