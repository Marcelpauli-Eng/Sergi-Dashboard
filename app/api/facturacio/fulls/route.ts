import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { ErrorAccionable, isConfigError } from "@/lib/env";
import { isDemoMode } from "@/lib/demo";
import { crearFullClient, enllacarFull, estatFulls, treureFull } from "@/lib/sheets/fulls-clients";

/**
 * El full de comandas de cada cliente (ver lib/sheets/fulls-clients.ts).
 *
 * GET  → con qué cuenta trabaja la app y el full de cada cliente guardado.
 * POST → { accio: "crear", client, correus }   crea uno nuevo y lo comparte.
 *        { accio: "enllacar", client, enllac }  apunta uno que ya existe.
 *        { accio: "treure", client }            se lo quita (no lo borra).
 *
 * `client` es su clave: el código o, si no tiene, el nombre (`clauClient`).
 */

const schema = z.discriminatedUnion("accio", [
  z.object({
    accio: z.literal("crear"),
    client: z.string().min(1).max(200),
    correus: z.string().max(2000),
  }),
  z.object({
    accio: z.literal("enllacar"),
    client: z.string().min(1).max(200),
    enllac: z.string().min(1).max(2000),
  }),
  z.object({
    accio: z.literal("treure"),
    client: z.string().min(1).max(200),
  }),
]);

function respostaError(error: unknown, que: string) {
  console.error(`Error ${que}:`, error);
  if (error instanceof ErrorAccionable || isConfigError(error)) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  const detall = error instanceof Error ? error.message.slice(0, 200) : String(error);
  return NextResponse.json({ error: `No s'ha pogut ${que}: ${detall}` }, { status: 502 });
}

export async function GET() {
  if (!(await getSession())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (isDemoMode()) return NextResponse.json({ compte: "", clients: [], demo: true });
  try {
    return NextResponse.json(await estatFulls());
  } catch (error) {
    return respostaError(error, "llegir els fulls dels clients");
  }
}

export async function POST(request: Request) {
  if (!(await getSession())) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Petició no vàlida." }, { status: 400 });
  }
  if (isDemoMode()) {
    return NextResponse.json({ error: "En el mode demo no es creen fulls." }, { status: 400 });
  }

  const dades = parsed.data;
  try {
    if (dades.accio === "crear") return NextResponse.json(await crearFullClient(dades.client, dades.correus));
    if (dades.accio === "enllacar") return NextResponse.json(await enllacarFull(dades.client, dades.enllac));
    return NextResponse.json(await treureFull(dades.client));
  } catch (error) {
    return respostaError(
      error,
      dades.accio === "crear" ? "crear el full" : dades.accio === "enllacar" ? "enllaçar el full" : "treure el full",
    );
  }
}
