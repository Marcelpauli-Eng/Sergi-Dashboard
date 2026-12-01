import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { crearSeguentFull, listSheetTabs, TAB_FACTURAS } from "@/lib/sheets";
import { esPotCrear, fullsDelSelector, seguentFull } from "@/lib/sheet-tab";
import { today } from "@/lib/dates";
import { env, isConfigError } from "@/lib/env";
import { isDemoMode } from "@/lib/demo";

/** Los fulls para el selector, del más viejo al más nuevo. */
function perAlSelector(allTabs: string[]): string[] {
  // El registro de facturas no es un mes de repartos: no pinta nada en el
  // selector de full. Se ve sobre todo desde que la lista subió a doce.
  // Los doce meses más recientes, por lo que dice su nombre y no por dónde
  // estén en el documento (ver `fullsDelSelector`). Doce y no tres porque
  // Informes compara meses entre sí: con tres no hay comparativa que valga.
  // Sigue siendo un tope para que una hoja con años de historia no llene
  // el desplegable.
  return fullsDelSelector(
    allTabs.filter((t) => t !== TAB_FACTURAS),
    today(env.timezone).slice(0, 7),
  );
}

/** Lo que ofrece el botón "+" del menú, o `null`. Ver `esPotCrear`. */
function nouFull(allTabs: string[]): { nom: string; de: string } | null {
  const pla = seguentFull(allTabs.filter((t) => t !== TAB_FACTURAS));
  return pla && esPotCrear(pla.nom, today(env.timezone).slice(0, 7)) ? pla : null;
}

/**
 * Devuelve la lista de pestañas (hojas) del Google Sheet.
 * El transportista la necesita para elegir de cuál cargar los pedidos.
 *
 * `nou` es el mes que crearía el botón del menú, y de cuál lo copiaría (ver
 * `seguentFull`). `null` si no hay ningún mes del que partir.
 */
export async function GET() {
  const driver = await getSession();
  if (!driver) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  try {
    const allTabs = await listSheetTabs();
    return NextResponse.json(
      { tabs: perAlSelector(allTabs), nou: nouFull(allTabs) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Error listando pestañas del Sheet:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "No se han podido leer las pestañas del Google Sheet",
      },
      { status: 500 },
    );
  }
}

const crearSchema = z.object({
  /** El nombre que enseñaba el botón: si ya no toca ese, no se crea nada. */
  nom: z.string().trim().min(1).max(60),
});

/**
 * Crea la pestaña del mes siguiente copiando el último (ver
 * `crearSeguentFull`). Devuelve la lista nueva para que el menú la enseñe
 * sin volver a pedirla.
 */
export async function POST(request: Request) {
  const driver = await getSession();
  if (!driver) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const parsed = crearSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Falta el nom del full" }, { status: 400 });
  }
  if (isDemoMode()) {
    return NextResponse.json({ error: "No disponible en mode demo" }, { status: 400 });
  }

  try {
    const creat = await crearSeguentFull(parsed.data.nom);
    const allTabs = await listSheetTabs();
    return NextResponse.json({
      ...creat,
      tabs: perAlSelector(allTabs),
      nou: nouFull(allTabs),
    });
  } catch (error) {
    console.error("Error creando el full del mes siguiente:", error);
    return NextResponse.json(
      {
        error: isConfigError(error)
          ? error.message
          : "No s'ha pogut crear el full al Google Sheet",
      },
      { status: isConfigError(error) ? 400 : 502 },
    );
  }
}
