# Pruebas de punta a punta contra un Google falso

La app entera (pantalla, servidor y hojas) sin tocar ninguna hoja de verdad.
El servidor de Next arranca con una precarga (`google-fals.mts`) que manda
Sheets, Maps y Routes a `../simulador-sheets.mts`, con hojas como las de la
oficina (`escenari.mts`): DIC 26 tabla de A a M, Bricomuebles y Green PVC,
comandas de hoy, de mañana, atrasadas, en la bossa y entregadas.

```bash
scripts/e2e/arrencar.sh                       # app nueva y hojas desde cero
node scripts/e2e/t1-avui.mjs                  # Avui: entregar, desfer, incidència, ordenar, ruta
scripts/e2e/arrencar.sh && node scripts/e2e/t2-fitxa-fulls-calendari.mjs
scripts/e2e/arrencar.sh && node scripts/e2e/t3-resta.mjs
scripts/e2e/arrencar.sh && node scripts/e2e/t4-factures-duplicat-escriptori.mjs
scripts/e2e/arrencar.sh && node scripts/e2e/t5-cobraments.mjs   # emetre, enviada, cobrada, data, esborrar
scripts/e2e/arrencar.sh && node scripts/e2e/t6-adreces.mjs      # cercador d'adreces (Places)
E2E_VOLUM=1 scripts/e2e/arrencar.sh && node scripts/e2e/t7-volum.mjs          # 120 pestanyes, 500 comandes més
E2E_LENT="NOV 26" scripts/e2e/arrencar.sh && node scripts/e2e/t8-canvis-de-mes.mjs   # canviar de mes, i app ↔ fulla
scripts/e2e/arrencar.sh && node scripts/e2e/t9-fulls-clients.mjs  # crear el full d'un client, enllaçar-ne un, i els errors de Google
```

`E2E_VOLUM=1` afegeix anys d'història i 500 comandes al mes; `E2E_LENT` fa
que les lectures d'un full tardin 3 s (`E2E_LENT_MS`), per provocar que la
resposta d'un mes arribi després que la d'un altre.

Necesitan Playwright con Chromium (`require("playwright")`). Cada paso apunta
lo que ve: `🐞` fallo, `✓` bien, y al final los errores de pantalla, las
peticiones que fallan y lo que Google marcaría en la hoja. Las capturas y el
estado de las hojas quedan en `$E2E_DIR` (por defecto `/tmp/reparto-e2e`).

Arranca cada recorrido con `arrencar.sh`: el servidor guarda la lista de
pestañas 5 minutos, y con hojas nuevas y servidor viejo se ven cosas raras.
