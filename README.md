# fb-kintamani-bot

Automatización de publicaciones de texto en grupos de Facebook usando Playwright en Windows 11 para terreno leasehold de 18 años en Kintamani, Bali.

## Requisitos previos

- **Node.js** (v18 o superior recomendado) instalado en Windows 11.
- Cuenta de Facebook con la interfaz en español (también incluye selectores de respaldo en inglés).

## Instalación paso a paso

1. **Instalar dependencias de Node.js:**
   ```powershell
   npm install
   ```

2. **Instalar el navegador Chromium para Playwright:**
   ```powershell
   npx playwright install chromium
   ```

3. **Iniciar sesión manualmente y guardar el perfil persistente:**
   ```powershell
   npm run login
   ```
   Se abrirá una ventana de Chromium en `https://www.facebook.com`. Inicia sesión manualmente con tu cuenta y, cuando veas tu feed principal, vuelve a la terminal y presiona `ENTER`. La sesión quedará guardada en `./fb-session`.

4. **Configurar los anuncios (`anuncios.json`):**
   Abre `anuncios.json` y reemplaza los textos placeholder (`PEGA AQUÍ TU VERSIÓN 1 (EN)`, etc.) con tus 7 versiones de anuncios (`1`–`4` en `"EN"`, `ID1`–`ID3` en `"ID"`).

5. **Configurar los grupos (`grupos.json`):**
   Abre `grupos.json` y reemplaza `https://www.facebook.com/groups/REEMPLAZAR_URL` por las URLs reales de cada grupo. Puedes activar o desactivar grupos cambiando `"activo": true` o `false`.

6. **Probar en modo simulación (sin publicar):**
   ```powershell
   npm run dry-run
   ```
   Simula la selección de grupos, navegación, scroll y escritura del texto sin hacer clic en "Publicar" ni modificar `grupos.json`.

7. **Ejecutar publicación real:**
   ```powershell
   npm start
   ```
   O haciendo doble clic en `ejecutar.bat`.

## Automatización con el Programador de tareas de Windows 11

1. Abre el **Programador de tareas** (`taskschd.msc`).
2. Haz clic en **Crear tarea básica...** y asígnale un nombre (por ejemplo, `FB Kintamani Bot`).
3. Elige el desencadenador deseado (por ejemplo, **Diariamente**).
4. En **Acción**, selecciona **Iniciar un programa**.
5. En **Programa o script**, selecciona el archivo `ejecutar.bat` dentro de la carpeta del proyecto.
6. Finaliza el asistente. El script se ejecutará automáticamente usando tu sesión guardada en `./fb-session`.
