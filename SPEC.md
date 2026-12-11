Crea un proyecto completo en Node.js llamado `fb-kintamani-bot` para automatizar publicaciones de texto en grupos de Facebook usando Playwright en Windows 11.

CONTEXTO DEL ENTORNO:
- La cuenta de Facebook del usuario tiene la interfaz configurada en ESPAÑOL (incluye selectores principales en español y fallback en inglés por seguridad).
- Solo se publicará texto (sin imágenes ni enlaces externos) para una única propiedad: terreno leasehold de 18 años en Kintamani, Bali.
- Debe usar un perfil persistente local (`./fb-session`) para mantener la sesión real iniciada y evitar inicios de sesión automatizados.

ARCHIVOS A CREAR EN LA RAÍZ DE `fb-kintamani-bot`:

1. `package.json`:
   - Dependencias: `"playwright"` (ESM `"type": "module"` o CommonJS limpio).
   - Scripts:
     - `"login": "node setup-login.js"`
     - `"start": "node publicar.js"`
     - `"dry-run": "node publicar.js --dry-run"` (simula toda la selección, navegación y escritura sin hacer clic final en "Publicar", ideal para verificar selectores la primera vez).

2. `setup-login.js`:
   - Abre Chromium visible (`headless: false`, viewport `1280x800`) usando `chromium.launchPersistentContext('./fb-session', { headless: false, viewport: { width: 1280, height: 800 }, args: ['--disable-notifications'] })`.
   - Navega a `https://www.facebook.com`.
   - Muestra un mensaje claro en consola pidiendo al usuario que inicie sesión manualmente en Facebook y luego presione ENTER en la terminal (usando `readline`) para cerrar el navegador de forma limpia y guardar la sesión en `./fb-session`.

3. `anuncios.json`:
   - Array de objetos con las 7 versiones de anuncios (`"1"`, `"2"`, `"3"`, `"4"` con `"idioma": "EN"` y `"ID1"`, `"ID2"`, `"ID3"` con `"idioma": "ID"`).
   - Cada objeto tiene: `{ "version": "1", "idioma": "EN", "texto": "..." }`.
   - Crea todas las entradas con textos placeholder claros indicando exactamente qué versión pegar en cada una (`PEGA AQUÍ TU VERSIÓN 1`, etc., hasta `ID3`).

4. `grupos.json`:
   - Array de objetos con la estructura exacta:
     {
       "nombre": "Nombre del grupo",
       "url": "https://www.facebook.com/groups/REEMPLAZAR_URL",
       "idioma": "EN",
       "ultima_fecha": "2026-12-01",
       "ultima_version": "1",
       "activo": true
     }
   - Precarga como ejemplos los grupos reales de Kintamani del usuario (con `"url": "https://www.facebook.com/groups/REEMPLAZAR_URL"` para que el usuario solo pegue los links):
     1. `"Land for Sale and Lease in Bali ONLY"` (`idioma: "EN"`)
     2. `"Bali Shop and Commercial Space For Rent"` (`idioma: "EN"`)
     3. `"Kintamani property & agent"` (`idioma: "EN"`)
     4. `"Info Kintamani"` (`idioma: "ID"`)
     5. `"Jual beli segala Barang kintamani bangli"` (`idioma: "ID"`)
     6. `"Bali Houses and Land"` (`idioma: "EN"`)
     7. `"Bali PROPERTY market"` (`idioma: "EN"`)

5. `publicar.js`:
   - Soporta flag opcional `--dry-run` desde `process.argv`.
   - Carga `grupos.json` y `anuncios.json`.
   - **Selección de grupos:**
     - Filtra grupos donde `activo === true`, `url` sea válida (no contenga `REEMPLAZAR_URL` ni esté vacía) y `ultima_fecha` sea `null` o hayan pasado al menos **5 días** respecto a la fecha actual.
     - Ordena de más antiguo a más reciente según `ultima_fecha` (`null` primero).
     - Elige aleatoriamente entre **5 y 6 grupos** como máximo para la tanda de hoy. Si hay menos disponibles, publica solo en los disponibles. Si hay 0, muestra mensaje y termina sin abrir el navegador.
   - **Selección de anuncio por grupo:**
     - Filtra en `anuncios.json` los anuncios que coincidan con `grupo.idioma` (`"EN"` o `"ID"`) y cuya `version` sea distinta a `grupo.ultima_version`. Si solo existe uno en ese idioma, usa ese. Elige uno al azar entre los válidos.
   - **Navegación y comportamiento humano (en un solo navegador persistente):**
     - Abre `launchPersistentContext('./fb-session', { headless: false, viewport: { width: 1280, height: 800 }, args: ['--disable-notifications'] })`.
     - Verifica primero si la sesión sigue activa (si redirige a login o aparece formulario de inicio de sesión, avisa en consola y aborta limpiamente).
     - Para cada grupo seleccionado:
       1. Navega a `grupo.url` (`waitUntil: 'domcontentloaded'`).
       2. Espera aleatoria de **5 a 10 segundos** mientras hace 2 o 3 pequeños scrolls verticales suaves (`mouse.wheel`) para simular lectura humana.
       3. Busca y hace clic en el disparador para crear publicación en el grupo, probando en orden selectores resilientes en español e inglés:
          - `div[role="button"]:has-text("Escribe algo...")`
          - `div[role="button"]:has-text("Crea una publicación pública...")`
          - `div[role="button"]:has-text("¿Qué estás pensando?")`
          - `div[role="button"]:has-text("Write something...")`
          - `div[role="button"]:has-text("Create a public post...")`
       4. Espera 2–3 segundos a que se abra el modal del editor y localiza el `div[role="textbox"][contenteditable="true"]` visible dentro del diálogo (`div[role="dialog"]`).
       5. Introduce el texto párrafo por párrafo (dividiendo por `\n`) usando `keyboard.insertText` o `keyboard.type` con pausas breves entre saltos de línea (`Shift+Enter` o `Enter`) para conservar el formato y emojis sin que Facebook rompa el texto.
       6. Espera aleatoria de **3 a 5 segundos**.
       7. Si `--dry-run` está activo, imprime en consola `[DRY-RUN] Listo para publicar en <nombre> (versión <version>)`, cierra el modal con `Escape` y no guarda cambios en `grupos.json`.
       8. Si es ejecución real: localiza el botón de publicar dentro del `div[role="dialog"]` (`div[role="button"][aria-label="Publicar"]`, `span:text-is("Publicar")`, `div[role="button"][aria-label="Post"]`, `span:text-is("Post")`), hace clic y espera **6 a 8 segundos** comprobando que el modal se cierre.
       9. Actualiza inmediatamente `grupos.json` guardando `ultima_fecha` en formato `YYYY-MM-DD` (hora local) y `ultima_version`, y añade una línea con fecha/hora, grupo, versión y estado en `logs.txt`.
       10. Si no es el último grupo de la tanda, espera una pausa aleatoria de **45 a 120 segundos** mostrando cuenta atrás cada 10 segundos en consola.
     - Manejo de errores por grupo: encierra cada grupo en `try/catch`; si un grupo falla (por ejemplo, requiere aprobación o cambió el selector), guarda captura de pantalla de error en `./errors/error-<timestamp>.png`, registra el fallo en `logs.txt` y continúa con el siguiente grupo.

6. Archivos de apoyo para Windows 11:
   - `ejecutar.bat`: entra con `cd /d "%~dp0"` y ejecuta `node publicar.js` dejando pausa al final solo si hubo error (`if errorlevel 1 pause`).
   - `.gitignore`: ignora `node_modules/`, `fb-session/`, `errors/` y `logs.txt`.
   - `README.md`: instrucciones claras paso a paso en español (`npm install`, `npx playwright install chromium`, `npm run login`, rellenar `anuncios.json` y `grupos.json`, probar con `npm run dry-run`, lanzar con `npm start` o `ejecutar.bat`, y cómo añadirlo al Programador de tareas de Windows 11).