"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, FilePlus2, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * El full de comandas de un cliente, dentro de su ficha en Ajustos →
 * Facturació. Con full propio, el cliente tiene su bossa en el calendario
 * (ver lib/sheets/fulls-clients.ts).
 *
 * Tres cosas: crearle uno nuevo (la app lo crea y lo comparte), enlazar uno
 * que ya exista (la salida cuando Google no deja crearlo a la app) y
 * quitárselo. Todo va directo al documento, sin esperar a "Desar".
 */

export interface EstatFulls {
  compte: string;
  clients: { clau: string; nom: string; full: string }[];
  demo?: boolean;
}

const CLAU_CORREUS = "reparto:correus-fulls";

function correusRecordats(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(CLAU_CORREUS) ?? "";
  } catch {
    return "";
  }
}

function recordarCorreus(correus: string): void {
  try {
    window.localStorage.setItem(CLAU_CORREUS, correus);
  } catch {
    // Sin almacenamiento no pasa nada: se vuelven a escribir.
  }
}

async function demanar(cos: Record<string, string>): Promise<{ full: string; compartitAmb?: string[] }> {
  const resposta = await fetch("/api/facturacio/fulls", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cos),
  });
  const dades = (await resposta.json().catch(() => ({}))) as {
    error?: string;
    full?: string;
    compartitAmb?: string[];
  };
  if (!resposta.ok) throw new Error(dades.error ?? `Error ${resposta.status}`);
  return { full: dades.full ?? "", compartitAmb: dades.compartitAmb };
}

/** El texto con los enlaces que lleve (el de activar la API, el del full) que se puedan tocar. */
function ambEnllacos(text: string) {
  return text.split(/(https:\/\/[^\s,]+)/).map((tros, i) =>
    i % 2 === 1 ? (
      <a key={i} href={tros} target="_blank" rel="noreferrer" className="break-all underline">
        {tros}
      </a>
    ) : (
      tros
    ),
  );
}

const INPUT =
  "w-full rounded-lg bg-muted px-3 py-2.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

export default function FullClient({
  clau,
  estat,
  errorEstat,
  onFull,
}: {
  /** La clave del cliente TAL COMO ESTÁ EN PANTALLA: código o, si no, nombre. */
  clau: string;
  estat: EstatFulls | null;
  errorEstat: string | null;
  onFull: (clau: string, full: string) => void;
}) {
  const [obert, setObert] = useState<"crear" | "enllacar" | "treure" | null>(null);
  const [correus, setCorreus] = useState(correusRecordats);
  const [enllac, setEnllac] = useState("");
  const [fent, setFent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fet, setFet] = useState<string | null>(null);
  // El resultado sale debajo del formulario, y en el móvil la barra de
  // "Desar" lo tapaba: se lleva a la vista.
  const resultat = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error || fet) resultat.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error, fet]);

  const cap = (
    <span className="mb-1 block text-xs font-medium text-muted-foreground">Full de comandes</span>
  );

  if (errorEstat) {
    return (
      <div>
        {cap}
        <p className="text-xs text-tertiary-foreground">{errorEstat}</p>
      </div>
    );
  }
  if (!estat) {
    return (
      <div>
        {cap}
        <p className="text-xs text-tertiary-foreground">Carregant…</p>
      </div>
    );
  }
  if (estat.demo) return null;

  const desat = clau.trim()
    ? estat.clients.find((c) => c.clau.trim().toLowerCase() === clau.trim().toLowerCase())
    : undefined;
  if (!desat) {
    return (
      <div>
        {cap}
        <p className="text-xs text-tertiary-foreground">
          Desa el client (botó «Desar») i torna a entrar per poder-li crear el seu full.
        </p>
      </div>
    );
  }

  const fer = async (cos: Record<string, string>, missatge: (r: { full: string; compartitAmb?: string[] }) => string) => {
    setFent(true);
    setError(null);
    setFet(null);
    try {
      const resultat = await demanar({ ...cos, client: desat.clau });
      onFull(desat.clau, resultat.full);
      setFet(missatge(resultat));
      setObert(null);
      setEnllac("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No s'ha pogut fer.");
    } finally {
      setFent(false);
    }
  };

  const crear = () => {
    recordarCorreus(correus);
    void fer({ accio: "crear", correus }, (r) =>
      `Fet: full creat i compartit amb ${(r.compartitAmb ?? []).join(", ")}. Les seves comandes surten a la seva bossa.`,
    );
  };

  return (
    <div className="space-y-2">
      {cap}

      {desat.full ? (
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={desat.full}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3.5 py-1.5 text-sm font-medium text-primary"
          >
            <ExternalLink className="size-4" />
            Obrir el seu full
          </a>
          {obert === "treure" ? (
            <>
              <Button size="sm" variant="outline" disabled={fent} onClick={() => void fer({ accio: "treure" }, () => "Fet: ja no té full. El document no s'ha esborrat.")}>
                {fent ? "Traient…" : "Sí, treure-li"}
              </Button>
              <Button size="sm" variant="ghost" disabled={fent} onClick={() => setObert(null)}>
                No
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setObert("treure")}>
              Treure
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={obert === "crear" ? "secondary" : "outline"}
            onClick={() => setObert(obert === "crear" ? null : "crear")}
          >
            <FilePlus2 />
            Crear-li un full
          </Button>
          <Button
            size="sm"
            variant={obert === "enllacar" ? "secondary" : "ghost"}
            onClick={() => setObert(obert === "enllacar" ? null : "enllacar")}
          >
            <Link2 />
            Ja en té un
          </Button>
        </div>
      )}

      {obert === "treure" && (
        <p className="text-xs text-tertiary-foreground">
          El full no s&apos;esborra: només deixa de sortir a l&apos;app. Es pot tornar a enllaçar.
        </p>
      )}

      {obert === "crear" && !desat.full && (
        <div className="space-y-2 rounded-xl bg-muted/50 p-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              Comparteix-lo amb (correus)
            </span>
            <input
              value={correus}
              onChange={(e) => setCorreus(e.target.value)}
              placeholder="oficina@exemple.com, client@exemple.com"
              inputMode="email"
              autoComplete="email"
              className={INPUT}
            />
          </label>
          <p className="text-xs text-tertiary-foreground">
            Seran editors i Google els enviarà un correu amb l&apos;enllaç. El full tindrà el mes
            d&apos;ara amb els mateixos títols que el full principal.
          </p>
          <Button size="sm" disabled={fent || correus.trim() === ""} onClick={crear}>
            {fent ? "Creant…" : "Crear el full"}
          </Button>
        </div>
      )}

      {obert === "enllacar" && !desat.full && (
        <div className="space-y-2 rounded-xl bg-muted/50 p-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              Enllaç del seu full
            </span>
            <input
              value={enllac}
              onChange={(e) => setEnllac(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/…"
              inputMode="url"
              className={INPUT}
            />
          </label>
          <p className="text-xs text-tertiary-foreground">
            Abans, comparteix-lo com a <strong>Editor</strong> amb{" "}
            <span className="break-all font-medium">{estat.compte}</span>.
          </p>
          <Button
            size="sm"
            disabled={fent || enllac.trim() === ""}
            onClick={() => void fer({ accio: "enllacar", enllac }, () => "Fet: full enllaçat. Les seves comandes surten a la seva bossa.")}
          >
            {fent ? "Comprovant…" : "Enllaçar"}
          </Button>
        </div>
      )}

      <div ref={resultat}>
        {error && (
          <p role="alert" className="rounded-xl bg-warning-surface px-3 py-2 text-sm text-warning-foreground break-words">
            {ambEnllacos(error)}
          </p>
        )}
        {fet && <p className="text-sm text-success">{fet}</p>}
      </div>
    </div>
  );
}
