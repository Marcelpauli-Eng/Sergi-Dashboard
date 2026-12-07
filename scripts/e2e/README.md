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
```

Necesitan Playwright con Chromium (`require("playwright")`). Cada paso apunta
lo que ve: `🐞` fallo, `✓` bien, y al final los errores de pantalla, las
peticiones que fallan y lo que Google marcaría en la hoja. Las capturas y el
estado de las hojas quedan en `$E2E_DIR` (por defecto `/tmp/reparto-e2e`).

Arranca cada recorrido con `arrencar.sh`: el servidor guarda la lista de
pestañas 5 minutos, y con hojas nuevas y servidor viejo se ven cosas raras.
