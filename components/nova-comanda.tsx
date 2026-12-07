"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronDown, ChevronLeft, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { getSelectedTab, refreshManifest, subscribeLocalPrefs } from "@/lib/sync";
import { avuiLocal, formatLongDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import CampAdreca from "@/components/camp-adreca";
import type { LlocTriat } from "@/lib/llocs";

/**
 * Crear una comanda a mano.
 *
 * Pantalla aparte y no un diálogo encima del calendario: es un formulario de
 * siete campos que se rellena de pie, con el móvil en una mano, y un diálogo
 * de esa altura acaba tapado por el teclado.
 *
 * Solo el número es obligatorio. Es la clave de todo lo demás —el importe,
 * la factura y la propia fila de la hoja se buscan por él— y el resto se
 * puede completar después desde la ficha, así que pedirlo todo aquí sería
 * poner una barrera donde no hace falta.
 */

/** Un campo del formulario: qué se guarda y cómo se teclea. */
const CAMPS = [
  {
    clau: "customer",
    etiqueta: "Client",
    exemple: "RICARD CIRCUNS",
    autoCapitalize: "characters",
  },
  { clau: "address", etiqueta: "Adreça", exemple: "Carrer Cabrerés, 2" },
  { clau: "city", etiqueta: "Població", exemple: "08500 Vic" },
  { clau: "phone", etiqueta: "Telèfon", exemple: "650 90 43 59", type: "tel" },
  { clau: "measures", etiqueta: "Mides", exemple: "100 x 80 x 120 cm" },
  { clau: "notes", etiqueta: "Observacions", exemple: "Trucar abans d'anar" },
] as const;

type Clau = (typeof CAMPS)[number]["clau"];

export default function NovaComanda({
  origen: origenInicial = "",
}: {
  /**
   * La bossa desde la que se ha pulsado "+": es la hoja que sale marcada,
   * pero se puede cambiar aquí. Ver `Order.origen`.
   */
  origen?: string;
}) {
  const router = useRouter();
  /*
    El día de hoy, solo en el móvil (`null` mientras se pinta en el
    servidor). El servidor no está en Madrid: entre las 00:00 y la 01:00 los
    dos decían un día distinto y React tiraba la página entera al hidratar
    —con lo que ya se hubiera escrito en el formulario—.
  */
  const avui = useSyncExternalStore(
    () => () => {},
    () => avuiLocal(),
    () => null,
  );

  /*
    El full donde se va a crear: el elegido a mano si lo hay, y si no, el que
    decida el servidor.

    Antes, sin elegir ninguno, se mandaba el del manifiesto descargado. Y eso
    el día 1 del mes creaba comandas invisibles: el manifiesto que tenías
    bajado era de SET 26, así que la comanda se escribía allí, mientras que la
    bossa —que pide la hoja sin decir cuál y deja decidir al servidor— ya
    estaba en OCT 26. Se apuntaba una comanda y no salía por ningún lado.

    Crear y leer tienen que pedir lo mismo: esto manda lo que manda
    `refreshManifest`, o sea la pestaña elegida a mano, o nada.
  */
  const triat = useSyncExternalStore(subscribeLocalPrefs, getSelectedTab, () => null);
  const desat = useLiveQuery(() => db.manifest.get("current"), []);
  /* Solo para decir en pantalla qué mes estás viendo; no decide dónde cae. */
  const mostrat = triat ?? desat?.data.sheetTab ?? null;
  /*
    En qué hoja se crea. Antes solo lo decidía qué "+" se pulsaba, y desde
    esta pantalla no había forma de verlo ni de cambiarlo: si entrabas por
    la bossa equivocada, la comanda iba a la otra empresa.
  */
  const origens = desat?.data.origens ?? [];
  const [origen, setOrigen] = useState(origenInicial);
  const bossa = origens.length > 1 ? origens.find((o) => o.id === origen) : undefined;
  /*
    La pestaña donde va a caer, para enseñarla antes de crear nada. La del
    documento elegido, que en el segundo se llama como quiera: sale del
    manifiesto, que es lo que se está leyendo ahora mismo en su bossa.
  */
  const fullDesti = bossa?.sheetTab || triat || mostrat;

  const [id, setId] = useState("");
  const [camps, setCamps] = useState<Record<Clau, string>>({
    customer: "",
    address: "",
    city: "",
    phone: "",
    measures: "",
    notes: "",
  });
  /*
    La dirección elegida de la lista de Google, si se ha elegido.

    Se manda con la comanda y la hace nacer con el punto exacto: ni hay que
    buscarla después, ni puede salir el centro del pueblo. Escribiéndola a
    mano se queda en `null` y se hace lo de siempre.
  */
  const [lloc, setLloc] = useState<LlocTriat | null>(null);
  const [desant, setDesant] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /*
    El número ya está en el full y hay que preguntar qué es.

    Casi siempre es un número mal tecleado y por eso no se crea a la primera.
    Pero una comanda que se entrega en dos veces son dos filas con el mismo
    número —una parte hoy, el resto cuando llegue—, y eso solo lo sabe quien
    la está creando. Se le pregunta y se reenvía con `afegirPart`.
  */
  const [repetida, setRepetida] = useState(false);

  const crear = async (afegirPart = false) => {
    if (id.trim() === "" || desant) return;
    setDesant(true);
    setError(null);
    try {
      const resposta = await fetch("/api/comandes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: id.trim(),
          ...camps,
          // Solo si la dirección sigue siendo la que se eligió: si después
          // se ha retocado a mano, el punto ya no es de esa dirección.
          ...(lloc && lloc.address === camps.address ? { lloc } : {}),
          ...(triat ? { sheetTab: triat } : {}),
          ...(origen ? { origen } : {}),
          ...(afegirPart ? { afegirPart: true } : {}),
        }),
      });
      const cos = (await resposta.json().catch(() => null)) as {
        error?: string;
        repetida?: boolean;
        full?: string;
      } | null;
      if (resposta.status === 409 && cos?.repetida) {
        setRepetida(true);
        setError(cos.error ?? null);
        setDesant(false);
        return;
      }
      if (!resposta.ok) throw new Error(cos?.error ?? "No s'ha pogut crear");
      /*
        Y se baja el full DONDE SE HA CREADO, que lo dice el servidor.

        Volver a la pantalla y esperar el refresco no basta: si lo que había
        bajado era de otro mes, la bossa enseñaría el de antes y la comanda
        no aparecería. Pidiendo el que contesta el servidor, lo que acabas de
        apuntar está ahí al llegar.
      */
      if (cos?.full) await refreshManifest(cos.full).catch(() => {});
      // A la bossa, que es donde acaba de caer: desde allí se le pone día.
      router.push("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error desconegut");
      setDesant(false);
    }
  };

  const canviarOrigen = (id: string) => {
    setOrigen(id);
    // Otra hoja, otra numeración: lo que se contestó de la anterior no vale
    // para esta.
    setRepetida(false);
    setError(null);
  };

  return (
    <div className="mx-auto flex min-h-svh w-full max-w-2xl flex-col">
      <header className="sticky top-0 z-20 bg-background pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2 px-3 py-2.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => router.push("/")}
            aria-label="Tornar"
          >
            <ChevronLeft />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold">Nova comanda</h1>
            <p className="truncate text-xs text-muted-foreground">
              {/*
                Dónde va a caer, con nombre y apellido: el documento y la
                pestaña. Con dos empresas, "s'afegirà al full del mes" no dice
                lo que hace falta saber —en qué hoja— y una comanda apuntada
                en la bossa de la otra empresa se iba a buscar al documento de
                siempre, donde no estaba.

                La pestaña del segundo documento es la del mismo mes que la
                del de siempre, aunque allí se llame de otra manera, y si no la
                tiene se la crea el servidor. Ver `resolverPestanya`.
              */}
              {`S'afegirà a ${bossa?.nom ?? origens[0]?.nom ?? "la fulla de sempre"}`}
              {fullDesti ? ` · full ${fullDesti}` : " · el full del mes en curs"}
            </p>
          </div>
        </div>
      </header>

      <form
        className="flex-1 space-y-5 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void crear();
        }}
      >
        {/* Con dos hojas, lo primero es a cuál va: el número se busca
            repetido en ESA hoja, y cada empresa numera por su cuenta. Dos
            botones y no un desplegable, que así se ven las dos a la vez. */}
        {origens.length > 1 && (
          <fieldset className="soft-card p-4">
            <legend className="sr-only">A quin full s&apos;afegeix</legend>
            <p className="text-sm font-medium">A quin full s&apos;afegeix</p>
            {origens.length > 2 ? (
              /* Con tres o más ya no caben en una fila de botones: se
                 partían en dos líneas y uno quedaba cortado. El desplegable
                 del teléfono, que es el que ya se sabe usar. */
              <div className="relative mt-2">
                <select
                  aria-label="A quin full s'afegeix"
                  value={origen}
                  onChange={(e) => canviarOrigen(e.target.value)}
                  className="w-full appearance-none truncate rounded-xl bg-muted py-2.5 pl-3 pr-10 text-base font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {origens.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.nom}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
              </div>
            ) : (
              <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                {origens.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => canviarOrigen(o.id)}
                    aria-pressed={origen === o.id}
                    className={cn(
                      "pressable truncate rounded-lg px-3 py-2 text-sm font-medium",
                      origen === o.id ? "bg-card text-primary shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    {o.nom}
                  </button>
                ))}
              </div>
            )}
          </fieldset>
        )}

        {/* El número, solo y arriba: es el único que hace falta de verdad. */}
        <div className="soft-card p-4">
          <label htmlFor="comanda" className="block text-sm font-medium">
            Nº de comanda
          </label>
          <input
            id="comanda"
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              // Otro número, otra pregunta: lo que se contestó del anterior
              // no vale para este.
              setRepetida(false);
              setError(null);
            }}
            autoFocus
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="C260600907W"
            aria-describedby="comanda-ajuda"
            className="mt-2 w-full rounded-xl bg-muted px-3 py-2.5 font-mono text-base outline-none placeholder:text-tertiary-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          <p id="comanda-ajuda" className="mt-2 text-xs text-muted-foreground">
            L&apos;únic obligatori. És el número amb el que es guarda
            l&apos;import i es fa la factura, així que ha de ser el mateix que
            fa servir l&apos;oficina.
          </p>
        </div>

        <div className="soft-card divide-y divide-border">
          {CAMPS.map((camp) => (
            <div key={camp.clau} className="p-4">
              <label htmlFor={camp.clau} className="block text-sm font-medium">
                {camp.etiqueta}
                <span className="ml-1.5 text-xs font-normal text-tertiary-foreground">
                  opcional
                </span>
              </label>
              {camp.clau === "address" ? (
                /* La dirección se elige de la lista de Google: es la única
                   forma de que el punto sea exacto seguro. Se puede escribir
                   a mano igual, que entonces se busca al hacer la ruta. */
                <CampAdreca
                  id={camp.clau}
                  value={camps.address}
                  onChange={(valor) => {
                    setLloc(null);
                    setCamps((previs) => ({ ...previs, address: valor }));
                  }}
                  onTriar={(triat) => {
                    setLloc(triat);
                    setCamps((previs) => ({
                      ...previs,
                      address: triat.address,
                      city: triat.city || previs.city,
                    }));
                  }}
                  placeholder={camp.exemple}
                />
              ) : (
                <input
                  id={camp.clau}
                  value={camps[camp.clau]}
                  onChange={(e) =>
                    setCamps((previs) => ({ ...previs, [camp.clau]: e.target.value }))
                  }
                  type={"type" in camp ? camp.type : "text"}
                  autoCapitalize={"autoCapitalize" in camp ? camp.autoCapitalize : undefined}
                  placeholder={camp.exemple}
                  className="mt-2 w-full rounded-xl bg-muted px-3 py-2.5 text-base outline-none placeholder:text-tertiary-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                />
              )}
            </div>
          ))}
        </div>

        <p className="px-1 text-xs text-tertiary-foreground">
          La data de creació la posa l&apos;app: avui
          {avui ? `, ${formatLongDate(avui)}` : ""}. La comanda va
          a la bossa i des d&apos;allà se li assigna dia.
        </p>

        {error && (
          <div className="rounded-xl bg-warning-surface px-4 py-2.5 text-sm text-warning-foreground">
            <p>{error}</p>
            {repetida && (
              <>
                <p className="mt-1">
                  Si és una altra part de la mateixa comanda —el que no cap en
                  un sol viatge— es pot afegir igualment: serà una entrega a
                  part, amb el seu dia i el seu import, amb el mateix número.
                  El client, l&apos;adreça i el telèfon es copien de la part
                  anterior; les mides i les notes, no, que són d&apos;aquest
                  viatge.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  disabled={desant}
                  onClick={() => void crear(true)}
                >
                  Afegir com a altra part del {id.trim()}
                </Button>
              </>
            )}
          </div>
        )}
      </form>

      {/* El botón, abajo y fijo: el formulario es más largo que la pantalla y
          si va al final hay que scrollear hasta el fondo para guardar. */}
      <div className="sticky bottom-0 border-t border-border bg-background p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <Button
          size="touch"
          className="w-full"
          disabled={id.trim() === "" || desant}
          onClick={() => void crear()}
        >
          <Plus strokeWidth={2.5} />
          {desant ? "Creant…" : "Crear comanda"}
        </Button>
      </div>
    </div>
  );
}
