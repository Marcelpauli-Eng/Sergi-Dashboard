# Configurar Google, paso a paso

Al terminar tendrás estos cinco datos para `.env.local`:

| Variable | Qué es |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | El email del "usuario robot" |
| `GOOGLE_PRIVATE_KEY` | Su contraseña, en forma de clave |
| `GOOGLE_SHEET_ID` | Qué documento hay que leer |
| `GOOGLE_SHEET_ID_FACTURAS` | El documento **privado**: facturas y precios |
| `GOOGLE_MAPS_API_KEY` | Para geocodificar y calcular rutas |

(Hay una sexta, `GOOGLE_SHEET_TAB`, que normalmente **no hace falta**: si el
documento tiene una pestaña por mes, la app busca sola la del mes en curso.)

Tiempo estimado: 20 minutos.

---

## Paso 1 · Crear el proyecto

1. Entra en **[console.cloud.google.com](https://console.cloud.google.com)**
   con la cuenta de Google que quieras (puede ser la de la empresa).
2. Arriba a la izquierda, junto al logo, hay un **selector de proyecto**.
   Púlsalo → **Proyecto nuevo**.
3. Nombre: `Reparto`. Pulsa **Crear**.
4. Espera unos segundos y **asegúrate de que el selector de arriba muestra
   "Reparto"**. Es el error más típico: hacer el resto de pasos dentro de
   otro proyecto.

## Paso 2 · Activar las tres APIs

Menú ☰ → **APIs y servicios** → **Biblioteca**.

Busca y activa estas tres, una a una (buscar → clic en el resultado →
botón **Habilitar**):

- **Google Sheets API**
- **Geocoding API**
- **Routes API**

> ⚠️ Cuidado: existe una "Directions API" antigua. La que usamos es
> **Routes API**, la nueva.

Y una cuarta, **opcional**: **Google Drive API**. Solo hace falta para que
la app cree sola el full de comandas de un cliente nuevo (Ajustos →
Facturació → "Crear-li un full"). Sin ella todo lo demás funciona, y si
alguien pulsa ese botón la app le da el enlace para activarla. Ver el
paso 12.

## Paso 3 · Activar la facturación

Las APIs de Maps (Geocoding y Routes) exigen una tarjeta asociada aunque no
llegues a pagar nada.

Menú ☰ → **Facturación** → **Vincular una cuenta de facturación** → sigue el
asistente y añade una tarjeta.

Hay un nivel gratuito mensual que para una flota pequeña cubre de sobra el
consumo, sobre todo porque esta app **cachea las coordenadas en el propio
Sheet** y solo geocodifica cada dirección una vez en su vida.

**Recomendación:** en *Facturación → Presupuestos y alertas*, crea un
presupuesto de, por ejemplo, 5 € con aviso por email. Así te enteras si algo
se dispara.

## Paso 4 · Crear la cuenta de servicio (el "robot")

Menú ☰ → **APIs y servicios** → **Credenciales**.

1. Arriba: **+ Crear credenciales** → **Cuenta de servicio**.
2. Nombre: `reparto`. Pulsa **Crear y continuar**.
3. Te pedirá "Conceder acceso a este proyecto (opcional)" → **sáltalo**,
   pulsa **Continuar**.
   No necesita ningún rol: sus permisos vendrán de compartirle el Sheet.
4. Pulsa **Listo**.

Ya tienes el robot. En la lista verás su email, con esta forma:

```
reparto@reparto-123456.iam.gserviceaccount.com
```

## Paso 5 · Descargar su clave

1. En la lista de credenciales, **haz clic en la cuenta de servicio** que
   acabas de crear.
2. Pestaña **Claves**.
3. **Agregar clave** → **Crear clave nueva** → formato **JSON** → **Crear**.

Se te descarga un archivo tipo `reparto-123456-a1b2c3d4.json`.

> 🔒 Ese archivo es la contraseña de acceso a tu Sheet. No lo subas a GitHub
> ni lo mandes por email.

**Ahora, en la carpeta del proyecto, ejecuta:**

```bash
npm run env:json -- ~/Downloads/reparto-123456-a1b2c3d4.json --write
```

Escribe `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` y
`SESSION_SECRET` directamente en tu `.env.local`, con el formato correcto y
sin tocar lo que ya hubiera dentro. Si el archivo ya tenía `SESSION_SECRET`
lo respeta, porque regenerarlo cerraría la sesión de todos los
transportistas.

Sin `--write` te imprime las líneas para pegarlas a mano, por si prefieres
verlas antes.

En cualquiera de los dos casos evitas el fallo más habitual de todos: pegar
la clave con saltos de línea reales en vez de con `\n` literales.

## Paso 6 · Crear la clave de API de Maps

Menú ☰ → **APIs y servicios** → **Credenciales**.

1. **+ Crear credenciales** → **Clave de API**.
2. Copia la clave que aparece → va en `GOOGLE_MAPS_API_KEY`.
3. Pulsa **Editar clave de API** para restringirla (importante: sin esto,
   quien la consiga puede gastar tu saldo):
   - **Restricciones de aplicación**: déjalo en **Ninguna**.
     La usa el servidor, y en Vercel la IP cambia, así que restringir por IP
     no funciona de forma fiable.
   - **Restricciones de API**: marca **Restringir clave** y selecciona
     únicamente **Geocoding API** y **Routes API**.
4. **Guardar**.

> La clave nunca sale del servidor: el navegador del transportista no la ve
> en ningún momento.

## Paso 7 · Compartir el Sheet con el robot

1. Abre tu Google Sheet.
2. Botón **Compartir** (arriba a la derecha).
3. Pega el email de la cuenta de servicio
   (`reparto@…iam.gserviceaccount.com`).
4. Cambia el permiso a **Editor** ← imprescindible, la app escribe el estado
   de las entregas. Con "Lector" no funciona.
5. **Enviar**.

Google te dirá que no ha podido enviar la notificación a esa dirección.
**Es normal**: es un robot, no tiene bandeja de entrada. El acceso queda
concedido igualmente.

## Paso 8 · Coger el ID del documento

Está en la URL del Sheet:

```
https://docs.google.com/spreadsheets/d/1a2B3cD4eF5gH6iJ7kL8mN9oP/edit#gid=0
                                       └────── GOOGLE_SHEET_ID ──────┘
```

La pestaña **no hace falta indicarla** si el documento tiene una por mes con
el mes en el nombre (`Agost 2026`, `08/2026`, `ago-26`…): la app pregunta a
Google qué pestañas hay y elige la de hoy, así que el día 1 no hay que tocar
nada.

Solo si quieres forzar una pestaña concreta, pon su nombre **exacto**
(respetando mayúsculas y acentos) en `GOOGLE_SHEET_TAB`.

> ⚠️ Si trabajas con pestañas mensuales, acuérdate de crear la del mes nuevo.
> Mientras no exista, la app tira de la más reciente anterior y avisa en los
> logs; ese día no saldrán pedidos, porque en la pestaña del mes pasado no
> hay ninguno con fecha de hoy. `npm run check` también te lo dice.

## Paso 9 · El segundo documento: el privado

El Sheet de arriba **lo comparte la empresa**: es su hoja de pedidos, la
necesita. Y Google Sheets **no sabe ocultar una pestaña** a quien tiene
acceso al documento — esconderla es cosmético, y la protección de hojas
limita la edición, no la lectura.

Así que lo que cobras no puede vivir ahí. Va en **otro documento**, que no
comparte nadie:

1. Google Sheets → **documento nuevo, en blanco**. No hace falta ponerle
   pestañas ni cabeceras: la app crea `Factures` (las facturas emitidas) e
   `Imports` (lo que cobras por cada porte) la primera vez que las necesita.
2. **Compartir** → el mismo email del robot → **Editor** → Enviar.
   Y a nadie más.
3. Coge su ID de la URL, igual que en el paso 8, y ponlo en
   `GOOGLE_SHEET_ID_FACTURAS`.

Sin esta variable el reparto funciona, pero no se puede facturar y **una
entrega con importe se queda pendiente de subir**: el precio no tiene dónde
guardarse. La app nunca lo escribe en la hoja de la empresa.

> **Si ya venías usando la columna `Import` de la hoja de repartos:** lo que
> haya escrito ahí lo sigue viendo la empresa. Para mudarlo:
>
> ```bash
> npm run migrar:imports              # solo copia
> npm run migrar:imports -- --borrar  # y vacía la columna original
> ```
>
> Primero sin `--borrar`, comprueba el resultado en el documento privado, y
> entonces vacía.

## Paso 10 · Rellenar `.env.local`

```bash
cp .env.example .env.local
```

Debe quedar así:

```bash
GOOGLE_SERVICE_ACCOUNT_EMAIL="reparto@reparto-123456.iam.gserviceaccount.com"
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIEvQ...\n-----END PRIVATE KEY-----\n"
GOOGLE_SHEET_ID="1a2B3cD4eF5gH6iJ7kL8mN9oP"
GOOGLE_SHEET_ID_FACTURAS="9zY8xW7vU6tS5rQ4pO3nM2l"
GOOGLE_MAPS_API_KEY="AIzaSy..."

DEPOT_ADDRESS="Carrer de Mallorca 401, 08013 Barcelona"
BUSINESS_TIMEZONE="Europe/Madrid"

SESSION_SECRET="...32+ caracteres aleatorios..."
DRIVERS="sergi:4821:Sergi Pons"
```

El PIN de `DRIVERS` te lo inventas tú. Si tu hoja tiene columna
`Transportista`, el **código** (`sergi`) tiene que coincidir con lo que ponga
en ella; si no la tiene, hay un solo transportista y verá todos los pedidos
del día.

## Paso 11 · Comprobar que todo está bien

```bash
npm run check
```

Recorre la cadena entera y se para en el primer punto que falle explicando
qué hacer. Si sale todo en verde, ya puedes arrancar:

```bash
npm run dev
```

## Paso 12 · El full de cada cliente (opcional)

Un cliente con full propio tiene su bossa en el calendario y sus comandas
se le facturan solo a él. Desde Ajustos → Facturació, en la ficha de un
cliente ya guardado, hay dos maneras:

- **"Crear-li un full"**: la app crea el documento, le pone la pestaña del
  mes con los mismos títulos que el principal, lo comparte como Editor con
  los correos que se escriban (Google les manda el enlace) y lo apunta.
  Necesita la **Google Drive API** activada (paso 2). El documento queda a
  nombre de la cuenta de servicio; la oficina es Editora.
- **"Ja en té un"**: se crea el full a mano en Drive, se comparte como
  **Editor** con el email de la cuenta de servicio (paso 7) y se pega su
  enlace. La app comprueba que puede abrirlo y escribir antes de apuntarlo.

> ⚠️ **Google puede no dejar crear fulls a la cuenta de servicio.** Las
> cuentas de servicio no tienen espacio propio en Drive (a las creadas
> desde 2025 Google les da 0), y entonces "Crear-li un full" contesta que
> no hay espacio. No es una avería: se usa "Ja en té un". Si la empresa
> tiene Google Workspace, la otra salida es una **unidad compartida**:
> se añade la cuenta de servicio como "Gestor de contenido" de una carpeta
> de esa unidad y se pone el ID de la carpeta en `GOOGLE_CARPETA_FULLS`.
> Los fulls se crean allí y gastan el espacio de la unidad.

Si algo falla a medio camino (un correo con el que Google no deja
compartir, un corte), la app borra el documento que había empezado: o se
crea todo, o no queda nada. Quitar el full a un cliente ("Treure") no
borra el documento; solo deja de salir en la app.

---

## Problemas frecuentes

**`invalid_grant: Invalid grant: account not found`**
El email de la cuenta de servicio está mal escrito. Cópialo del campo
`client_email` del JSON.

**`invalid_grant` sin más detalle**
La clave privada tiene saltos de línea reales. Vuelve a generar las líneas
con `npm run env:json`.

**`403` / "no tiene acceso"**
No has compartido el Sheet con el robot, o lo compartiste como Lector.
Repite el paso 7 con permiso de **Editor**.

**`404` / "no existe ningún documento"**
El `GOOGLE_SHEET_ID` está mal. Es solo el trozo entre `/d/` y `/edit`, sin
barras.

**"El documento no tiene ninguna pestaña llamada X"**
`npm run check` te lista las pestañas que sí existen. Copia el nombre exacto.

**"No existe la pestaña de YYYY-MM: se usará …, la más reciente"**
Es un aviso, no un error: falta la pestaña de este mes. Créala con el mes en
el nombre y la app la cogerá sola. Hasta entonces no saldrán pedidos.

**"No hay ninguna pestaña que corresponda al mes en curso"**
Esto sí es un error: no hay ni la de este mes ni ninguna anterior que se
pueda fechar por el nombre. `npm run check` te lista las que hay.

**"Faltan columnas obligatorias" con la hoja aparentemente bien**
Mira la **fila 1** de esa pestaña concreta: si alguien pisó la celda de la
cabecera (un código postal, un "Columna 1"), esa columna deja de reconocerse.
`npm run check` imprime la fila 1 tal cual para que se vea al momento.

**`REQUEST_DENIED` al calcular la ruta**
Falta habilitar Geocoding API o Routes API (paso 2), o la clave de API está
restringida a otras APIs distintas (paso 6).

**Todo verde pero no aparecen pedidos**
El código de `DRIVERS` no coincide con el de la columna `Transportista`.
`npm run check` te enseña los códigos que ha encontrado en el Sheet.
