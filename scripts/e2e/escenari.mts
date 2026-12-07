/**
 * Las hojas con las que arranca la app en las pruebas de punta a punta:
 * como las de la oficina, con fechas alrededor de HOY para que Avui, el
 * calendario y las atrasadas tengan de todo.
 *
 * - "Transports Winkaplast" (el de siempre): NOV 26 normal y DIC 26 tabla de
 *   A a M con las columnas de la app fuera (N a S), como la de verdad.
 * - El privado: Clients (Bricomuebles y Green PVC con su hoja), Imports.
 * - Bricomuebles y Green PVC: pestañas creadas por la app, sin tabla.
 */
import { type SimuladorSheets, serial, type Taula } from "../simulador-sheets.mts";

export const OFICINA = "doc-oficina";
export const PRIVAT = "doc-privat";
export const BRICO = "doc-brico";
export const GREEN = "doc-green";

export const CAP = [
  "Data", "Client", "Adreça", "Població", "Telèfon", "Mides", "Nº Comanda",
  "Cost despesa Winka", "Prioritat", "Estat de l'entrega", "Column 13", "Data entrega",
  "Comentaris/Observacions", "Incidencia", "_lat", "_lng", "_geo", "_placeId", "_precisio",
];
export const COL = (nom: string) => CAP.indexOf(nom);
export const ESTATS = ["Pendent", "Incidencia", "Entregat", "En curs"];

/** Un día relativo a hoy (en Madrid), como serial de Sheets. */
function dia(avui: string, mes = 0, dies = 0, h = 0, m = 0): number {
  const [a, mm, d] = avui.split("-").map(Number);
  const data = new Date(Date.UTC(a, mm - 1 + mes, d + dies));
  return serial(data.getUTCFullYear(), data.getUTCMonth() + 1, data.getUTCDate(), h, m);
}

interface Fila {
  codi: string;
  client: string;
  adreca?: string;
  poble?: string;
  telefon?: string;
  /** Día de reparto, o vacío (bossa). */
  dia?: number | "";
  estat?: string;
  coords?: [number, number];
}

function fila(f: Fila, creada: number): unknown[] {
  const r: unknown[] = Array(CAP.length).fill("");
  r[COL("Data")] = creada;
  r[COL("Client")] = f.client;
  r[COL("Adreça")] = f.adreca ?? "";
  r[COL("Població")] = f.poble ?? "";
  r[COL("Telèfon")] = f.telefon ?? "";
  r[COL("Nº Comanda")] = f.codi;
  r[COL("Prioritat")] = "Normal";
  r[COL("Estat de l'entrega")] = f.estat ?? "";
  r[COL("Data entrega")] = f.dia ?? "";
  if (f.coords) {
    r[COL("_lat")] = f.coords[0];
    r[COL("_lng")] = f.coords[1];
    r[COL("_geo")] = `${f.adreca}, ${f.poble}`;
    r[COL("_precisio")] = "portal";
  }
  return r;
}

export function muntarEscenari(sim: SimuladorSheets, avui: string): void {
  const creada = dia(avui, 0, -6);
  const dic: Fila[] = [
    { codi: "C26110001", client: "MARIA SOLER", adreca: "Carrer Estatut 52", poble: "08776 Piera", telefon: "658059343", dia: dia(avui), coords: [41.52, 1.75] },
    { codi: "C26110002", client: "JULIA CASAS", adreca: "Carrer Major 3", poble: "08755 Castellbisbal", telefon: "600111222", dia: dia(avui), coords: [41.47, 1.98] },
    { codi: "C26110003", client: "ALEJANDRO RUIZ", adreca: "", poble: "08640 Olesa de Montserrat", dia: dia(avui) },
    { codi: "C26110004", client: "PERE VIDAL", adreca: "Rambla Nova 10", poble: "43001 Tarragona", dia: dia(avui, 0, -1, 10, 30), estat: "Entregat", coords: [41.11, 1.25] },
    { codi: "C26110005", client: "ANNA PUIG", adreca: "Carrer Gran 8", poble: "08500 Vic", dia: "" },
    { codi: "C26110006", client: "JOAN SERRA", adreca: "Avinguda Diagonal 100", poble: "08019 Barcelona", dia: dia(avui, 0, 1), coords: [41.4, 2.19] },
    { codi: "C26110007", client: "ROSA MARTI", adreca: "Carrer Nou 4", poble: "08221 Terrassa", dia: dia(avui, 0, -3), coords: [41.56, 2.01] },
  ];
  const nov: Fila[] = [
    { codi: "C26100001", client: "NOVEMBRE U", adreca: "Carrer U 1", poble: "08001 Barcelona", dia: dia(avui, -1, -2, 9, 0), estat: "Entregat" },
    { codi: "C26100002", client: "NOVEMBRE DOS", adreca: "Carrer Dos 2", poble: "08001 Barcelona", dia: "" },
  ];
  const mesNom = (mes: number) => {
    const [a, m] = avui.split("-").map(Number);
    const d = new Date(Date.UTC(a, m - 1 + mes, 1));
    const noms = ["GEN", "FEB", "MAR", "ABR", "MAI", "JUNY", "JUL", "AGO", "SET", "OCT", "NOV", "DIC"];
    return `${noms[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
  };
  const ara = mesNom(0);
  const abans = mesNom(-1);

  /*
    Con E2E_VOLUM=1, lo de años de uso: 118 meses más de historia (60
    comandas cada uno) y 500 comandas más en el mes en curso, repartidas
    por los días del mes, unas entregadas y otras en la bossa.
  */
  const volum = process.env.E2E_VOLUM === "1";
  const historia: { title: string; files: unknown[][] }[] = [];
  const extra: Fila[] = [];
  if (volum) {
    for (let mes = -119; mes <= -2; mes++) {
      historia.push({
        title: mesNom(mes),
        files: [CAP, ...Array.from({ length: 60 }, (_, i) => fila({ codi: `H${mes}_${i}`, client: `HISTORIC ${i}`, adreca: "Carrer Vell 1", poble: "08001 Barcelona", dia: dia(avui, mes, 0, 10, 0), estat: "Entregat" }, creada))],
      });
    }
    for (let i = 0; i < 500; i++) {
      const d = (i % 28) - 6;
      extra.push({
        codi: `V${i}`,
        client: `VOLUM ${i}`,
        adreca: `Carrer ${i}`,
        poble: "08001 Barcelona",
        dia: i % 5 === 0 ? "" : dia(avui, 0, d, d < 0 ? 11 : 0, 0),
        estat: d < 0 && i % 5 !== 0 ? "Entregat" : "",
        coords: [41.38 + (i % 50) / 1000, 2.1 + (i % 37) / 1000],
      });
    }
  }

  sim.doc(OFICINA, [
    ...historia,
    { title: abans, files: [CAP, ...nov.map((f) => fila(f, creada))] },
    { title: ara, files: [CAP, ...[...dic, ...extra].map((f) => fila(f, creada))] },
  ]);
  // El mes en curso es una tabla de A a M, con 4 filas vacías al final.
  const taula: Taula = {
    nom: "Tabla_23",
    fila: 0,
    fi: dic.length + extra.length + 5,
    col: 0,
    columnes: CAP.slice(0, COL("Comentaris/Observacions") + 1).map((nom) =>
      nom === "Data" || nom === "Data entrega"
        ? { tipus: "DATA" as const }
        : nom === "Estat de l'entrega"
          ? { tipus: "DESPLEGABLE" as const, opcions: ESTATS }
          : nom === "Prioritat"
            ? { tipus: "DESPLEGABLE" as const, opcions: ["Urgent", "Normal", "P2", "P3"] }
            : { tipus: "TEXT" as const },
    ),
    colors: { capcalera: "#5b5fc7", bandes: ["#ffffff", "#eef0fb"] },
  };
  sim.posarTaula(OFICINA, ara, taula);
  sim.posarFormat(OFICINA, abans, [0, 1], [0, CAP.length], { fons: "#cfe2f3", negreta: true });
  for (const c of [COL("Data"), COL("Data entrega")]) sim.posarFormat(OFICINA, abans, [1, 40], [c, c + 1], { numero: "DATA" });
  sim.posarDesplegable(OFICINA, abans, [1, 40], COL("Estat de l'entrega"), ESTATS);

  sim.doc(PRIVAT, [
    {
      title: "Clients",
      files: [
        ["Codi", "Nom", "NIF", "Adreça", "CP", "Població", "Província", "Full"],
        ["BRI", "Bricomuebles", "B12345678", "C/ Indústria 1", "08000", "Barcelona", "Barcelona", BRICO],
        ["GRE", "GREEN PVC 2010 SL", "B87654321", "Av. Verda 2", "17457", "Riudellots", "Girona", GREEN],
      ],
    },
    { title: "Imports", files: [["Comanda", "Import", "Full", "Actualitzat"], ["C26110004", 52.39, ara, ""]] },
  ]);
  const brico = (codi: string, client: string, d: number | "") => {
    const r = fila({ codi, client, adreca: "Carrer Brico 1", poble: "08770 Sant Sadurní", dia: d, coords: [41.42, 1.78] }, creada);
    return r;
  };
  sim.doc(BRICO, [{ title: ara, files: [CAP, brico("1308008928", "MARIA BRICO", dia(avui)), brico("1308008929", "JORDI BRICO", "")] }]);
  sim.doc(GREEN, [{ title: ara, files: [CAP] }]);
}
