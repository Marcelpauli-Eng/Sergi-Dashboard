/**
 * El transporte con la API de Google Drive. Solo para lo que la de Sheets
 * no sabe hacer: crear un documento nuevo, compartirlo y, si algo sale mal a
 * medias, borrarlo. Ver lib/sheets/fulls-clients.ts.
 */
import "server-only";
import { googleAccessToken } from "../google-auth";

const API = "https://www.googleapis.com/drive/v3";

/**
 * Google Drive ha dicho que no, con lo que hace falta para explicar por qué.
 *
 * `motiu` es el `reason` de Google: "storageQuotaExceeded" (la cuenta de
 * servicio no tiene espacio), "accessNotConfigured" o "SERVICE_DISABLED" (la
 * API de Drive no está activada en el proyecto), "invalidSharingRequest"
 * (un correo con el que no se puede compartir)… `activar` es el enlace que
 * da Google para activar la API cuando falta.
 */
export class ErrorDrive extends Error {
  constructor(
    readonly status: number,
    readonly motius: string[],
    readonly detall: string,
    readonly activar: string | null,
  ) {
    super(`Google Drive respondió ${status}: ${detall.slice(0, 300)}`);
    this.name = "ErrorDrive";
  }

  te(...motius: string[]): boolean {
    return motius.some((m) => this.motius.includes(m));
  }
}

interface CosError {
  error?: {
    message?: string;
    errors?: { reason?: string }[];
    details?: { reason?: string; metadata?: { activationUrl?: string } }[];
  };
}

/** Lo que interesa de un error de Google, salga en el formato que salga. */
export function llegirErrorDrive(status: number, text: string): ErrorDrive {
  let cos: CosError = {};
  try {
    cos = JSON.parse(text) as CosError;
  } catch {
    // No es JSON (una página de error de un proxy): se queda el texto.
  }
  const missatge = cos.error?.message ?? text;
  const motius = [
    ...(cos.error?.errors ?? []).map((e) => e.reason),
    ...(cos.error?.details ?? []).map((d) => d.reason),
  ].filter((m): m is string => typeof m === "string" && m !== "");
  const activar =
    cos.error?.details?.find((d) => d.metadata?.activationUrl)?.metadata?.activationUrl ??
    missatge.match(/https:\/\/console\.(?:developers|cloud)\.google\.com\/apis\/api\/drive\.googleapis\.com\/\S*?(?=\s|$|\)| then)/)?.[0] ??
    null;
  return new ErrorDrive(status, motius, missatge, activar);
}

/** Como en Sheets: un 429 es que ni lo ha mirado, y repetir es seguro. */
const ESPERES_429_MS = [700, 1_800];

/**
 * Una llamada a la API de Drive. `null` cuando Google no devuelve cuerpo
 * (borrar contesta 204).
 */
export async function driveFetch(path: string, init?: RequestInit): Promise<unknown> {
  const token = await googleAccessToken("drive");
  let response: Response;
  for (let intent = 0; ; intent++) {
    response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...init?.headers,
      },
      cache: "no-store",
    });
    if (response.status !== 429 || intent >= ESPERES_429_MS.length) break;
    await new Promise((fet) => setTimeout(fet, ESPERES_429_MS[intent] + Math.random() * 300));
  }

  if (!response.ok) throw llegirErrorDrive(response.status, await response.text());
  if (response.status === 204) return null;
  const text = await response.text();
  return text === "" ? null : JSON.parse(text);
}
