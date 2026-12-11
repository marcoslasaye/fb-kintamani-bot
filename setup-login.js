import { chromium } from 'playwright';
import readline from 'readline';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SESSION_DIR = path.join(__dirname, 'fb-session');

async function main() {
  console.log('Iniciando navegador con perfil persistente en:', SESSION_DIR);

  const context = await chromium.launchPersistentContext(SESSION_DIR, {
    headless: false,
    viewport: null,
    args: ['--disable-notifications', '--start-maximized']
  });

  const page = context.pages()[0] || await context.newPage();
  await page.bringToFront();
  await page.goto('https://www.facebook.com', { waitUntil: 'domcontentloaded' });

  console.log('\n======================================================');
  console.log('Por favor, inicia sesión manualmente en Facebook en la');
  console.log('ventana del navegador que se acaba de abrir.');
  console.log('Cuando hayas iniciado sesión y veas tu feed principal,');
  console.log('vuelve aquí y presiona ENTER para guardar la sesión.');
  console.log('======================================================\n');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  await new Promise((resolve) => {
    rl.question('Presiona ENTER para cerrar el navegador y guardar la sesión... ', () => {
      rl.close();
      resolve();
    });
  });

  await context.close();
  console.log('Sesión guardada correctamente en ./fb-session. Ya puedes ejecutar "npm run dry-run" o "npm start".');
}

main().catch((err) => {
  console.error('Error en setup-login.js:', err);
  process.exit(1);
});
