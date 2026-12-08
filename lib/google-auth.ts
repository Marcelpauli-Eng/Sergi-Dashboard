import "server-only";
import { JWT } from "google-auth-library";
import { env } from "./env";

/**
 * Clientes JWT del service account, a nivel de módulo para que el token
 * cacheado se reaproveche entre peticiones dentro de la misma instancia
 * del servidor. Sin esto pediríamos un token nuevo a Google en cada request.
 *
 * Dos y no uno: el de siempre solo puede tocar hojas de cálculo, y es el que
 * usa toda la app. El de Drive existe para una cosa —crear el full de un
 * cliente y compartirlo (ver lib/sheets/fulls-clients.ts)— y con
 * `drive.file` solo ve los archivos que ha creado él. Separados, un permiso
 * de más o una API de Drive sin activar no pueden tumbar las lecturas de
 * siempre.
 */
const ABASTS = {
  sheets: ["https://www.googleapis.com/auth/spreadsheets"],
  drive: ["https://www.googleapis.com/auth/drive.file"],
} as const;

const cached = new Map<keyof typeof ABASTS, JWT>();

function client(abast: keyof typeof ABASTS): JWT {
  let jwt = cached.get(abast);
  if (!jwt) {
    jwt = new JWT({
      email: env.google.serviceAccountEmail,
      key: env.google.privateKey,
      scopes: [...ABASTS[abast]],
    });
    cached.set(abast, jwt);
  }
  return jwt;
}

export async function googleAccessToken(abast: keyof typeof ABASTS = "sheets"): Promise<string> {
  const { token } = await client(abast).getAccessToken();
  if (!token) {
    throw new Error(
      "Google no devolvió un token de acceso. Revisa GOOGLE_SERVICE_ACCOUNT_EMAIL y GOOGLE_PRIVATE_KEY.",
    );
  }
  return token;
}
