import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SESSION_DIR = path.join(__dirname, 'fb-session');
const GRUPOS_PATH = path.join(__dirname, 'grupos.json');
const ANUNCIOS_PATH = path.join(__dirname, 'anuncios.json');
const LOGS_PATH = path.join(__dirname, 'logs.txt');
const ERRORS_DIR = path.join(__dirname, 'errors');

const IS_DRY_RUN = process.argv.includes('--dry-run');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getLocalTimestamp(date = new Date()) {
  const datePart = getLocalDateString(date);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  return `${datePart} ${hours}:${minutes}:${seconds}`;
}

function daysSince(dateStr) {
  if (!dateStr) return Infinity;
  const todayStr = getLocalDateString();
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [dy, dm, dd] = dateStr.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const pastUtc = Date.UTC(dy, dm - 1, dd);
  return Math.floor((todayUtc - pastUtc) / (1000 * 60 * 60 * 24));
}

function appendLog(grupoNombre, version, estado) {
  const line = `[${getLocalTimestamp()}] | Grupo: ${grupoNombre} | Versión: ${version} | Estado: ${estado}\n`;
  fs.appendFileSync(LOGS_PATH, line, 'utf8');
}

function saveGrupos(grupos) {
  fs.writeFileSync(GRUPOS_PATH, JSON.stringify(grupos, null, 2) + '\n', 'utf8');
}

function selectGrupos(grupos) {
  const elegibles = grupos.filter((g) => {
    if (g.activo !== true) return false;
    if (!g.url || typeof g.url !== 'string' || g.url.trim() === '' || g.url.includes('REEMPLAZAR_URL')) {
      return false;
    }
    return daysSince(g.ultima_fecha) >= 5;
  });

  elegibles.sort((a, b) => {
    if (!a.ultima_fecha && !b.ultima_fecha) return 0;
    if (!a.ultima_fecha) return -1;
    if (!b.ultima_fecha) return 1;
    return a.ultima_fecha.localeCompare(b.ultima_fecha);
  });

  if (elegibles.length === 0) {
    return [];
  }

  const maxToday = randomInt(5, 6);
  const count = Math.min(elegibles.length, maxToday);

  // Mezcla aleatoria dentro de los elegibles priorizados o selección directa hasta count
  const pool = [...elegibles];
  const selected = [];
  while (selected.length < count && pool.length > 0) {
    // Tomamos de los más antiguos primero; si hay empate o queremos variedad, elegimos
    const idx = randomInt(0, Math.min(pool.length - 1, count - 1));
    selected.push(pool.splice(idx, 1)[0]);
  }
  return selected;
}

function selectAnuncio(anuncios, grupo) {
  const porIdioma = anuncios.filter((a) => a.idioma === grupo.idioma);
  if (porIdioma.length === 0) return null;
  if (porIdioma.length === 1) return porIdioma[0];

  const distintos = porIdioma.filter((a) => a.version !== grupo.ultima_version);
  const pool = distintos.length > 0 ? distintos : porIdioma;
  return pool[randomInt(0, pool.length - 1)];
}

async function checkSessionActive(page) {
  await page.goto('https://www.facebook.com', { waitUntil: 'domcontentloaded' });
  await sleep(3000);

  const currentUrl = page.url();
  if (currentUrl.includes('/login') || currentUrl.includes('checkpoint')) {
    return false;
  }

  const loginInput = await page.locator('input[name="email"], input[name="pass"]').first().isVisible().catch(() => false);
  if (loginInput) {
    return false;
  }

  return true;
}

async function simulateHumanReading(page) {
  const totalWaitMs = randomInt(5000, 10000);
  const scrolls = randomInt(2, 3);
  const stepWait = Math.floor(totalWaitMs / (scrolls + 1));

  await sleep(stepWait);
  for (let i = 0; i < scrolls; i++) {
    const deltaY = randomInt(180, 420);
    await page.mouse.wheel(0, deltaY);
    await sleep(stepWait);
  }
}

async function findFirstVisible(locatorList, timeoutMs = 5000) {
  for (const locator of locatorList) {
    try {
      await locator.first().waitFor({ state: 'visible', timeout: timeoutMs });
      return locator.first();
    } catch {
      // Probar siguiente selector
    }
  }
  return null;
}

async function typeParagraphs(page, textbox, texto) {
  await textbox.click();
  await sleep(500);

  const paragraphs = texto.split(/\r?\n/);
  for (let i = 0; i < paragraphs.length; i++) {
    const line = paragraphs[i];
    if (line.length > 0) {
      await page.keyboard.insertText(line);
    }
    if (i < paragraphs.length - 1) {
      await sleep(randomInt(150, 350));
      await page.keyboard.press('Shift+Enter');
      await sleep(randomInt(150, 350));
    }
  }
}

async function countdownPause(seconds) {
  let remaining = seconds;
  while (remaining > 0) {
    console.log(`Esperando ${remaining}s antes del siguiente grupo...`);
    const step = Math.min(10, remaining);
    await sleep(step * 1000);
    remaining -= step;
  }
}

async function main() {
  if (IS_DRY_RUN) {
    console.log('=== MODO DRY-RUN ACTIVADO (no se publicará ni se guardarán cambios) ===');
  }

  const grupos = JSON.parse(fs.readFileSync(GRUPOS_PATH, 'utf8'));
  const anuncios = JSON.parse(fs.readFileSync(ANUNCIOS_PATH, 'utf8'));

  const seleccionados = selectGrupos(grupos);
  if (seleccionados.length === 0) {
    console.log('No hay grupos disponibles para publicar hoy (revisa activo, URLs o la regla de 5 días).');
    return;
  }

  console.log(`Grupos seleccionados para esta tanda (${seleccionados.length}):`);
  seleccionados.forEach((g, idx) => console.log(`  ${idx + 1}. ${g.nombre} (${g.idioma})`));

  const context = await chromium.launchPersistentContext(SESSION_DIR, {
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: ['--disable-notifications']
  });

  const page = context.pages()[0] || await context.newPage();

  try {
    const sessionOk = await checkSessionActive(page);
    if (!sessionOk) {
      console.error('ERROR: La sesión de Facebook no está activa o requiere inicio de sesión.');
      console.error('Ejecuta "npm run login" para iniciar sesión manualmente y vuelve a intentarlo.');
      await context.close();
      process.exit(1);
    }

    for (let i = 0; i < seleccionados.length; i++) {
      const grupo = seleccionados[i];
      const anuncio = selectAnuncio(anuncios, grupo);

      if (!anuncio) {
        console.warn(`No se encontró anuncio para el idioma "${grupo.idioma}" en el grupo "${grupo.nombre}". Saltando...`);
        continue;
      }

      console.log(`\n[${i + 1}/${seleccionados.length}] Procesando: ${grupo.nombre} (versión ${anuncio.version})`);

      try {
        await page.goto(grupo.url, { waitUntil: 'domcontentloaded' });
        await simulateHumanReading(page);
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
        await sleep(1000);

        const triggerSelectors = [
          page.locator('div[role="button"]:has-text("Escribe algo")'),
          page.getByText('Escribe algo'),
          page.locator('div[role="button"]:has-text("Crea una publicación pública")'),
          page.locator('div[role="button"]:has-text("¿Qué estás pensando?")'),
          page.locator('div[role="button"]:has-text("Write something")'),
          page.getByText('Write something'),
          page.locator('div[role="button"]:has-text("Create a public post")')
        ];

        const trigger = await findFirstVisible(triggerSelectors, 4000);
        if (!trigger) {
          throw new Error('No se encontró el botón para crear publicación en el grupo.');
        }

        await trigger.click();
        await sleep(randomInt(2000, 3000));

        const dialog = page.locator('div[role="dialog"]:has(div[role="textbox"][contenteditable="true"])').first();
        await dialog.waitFor({ state: 'visible', timeout: 8000 });

        const textbox = dialog.locator('div[role="textbox"][contenteditable="true"]').first();
        await textbox.waitFor({ state: 'visible', timeout: 8000 });

        await typeParagraphs(page, textbox, anuncio.texto);
        await sleep(randomInt(3000, 5000));

        if (IS_DRY_RUN) {
          console.log(`[DRY-RUN] Listo para publicar en ${grupo.nombre} (versión ${anuncio.version})`);
          await page.keyboard.press('Escape');
          await sleep(1000);
        } else {
          const publishSelectors = [
            dialog.locator('div[role="button"][aria-label="Publicar"]'),
            dialog.locator('span:text-is("Publicar")'),
            dialog.locator('div[role="button"][aria-label="Post"]'),
            dialog.locator('span:text-is("Post")')
          ];

          const publishBtn = await findFirstVisible(publishSelectors, 4000);
          if (!publishBtn) {
            throw new Error('No se encontró el botón de Publicar dentro del diálogo.');
          }

          await publishBtn.click();
          await sleep(randomInt(6000, 8000));

          const stillOpen = await dialog.isVisible().catch(() => false);
          if (stillOpen) {
            throw new Error('El modal de publicación no se cerró tras hacer clic en Publicar.');
          }

          grupo.ultima_fecha = getLocalDateString();
          grupo.ultima_version = anuncio.version;
          saveGrupos(grupos);
          appendLog(grupo.nombre, anuncio.version, 'PUBLICADO');
          console.log(`Publicado correctamente en "${grupo.nombre}" (versión ${anuncio.version}).`);
        }
      } catch (err) {
        console.error(`Error en grupo "${grupo.nombre}":`, err.message);
        if (!fs.existsSync(ERRORS_DIR)) {
          fs.mkdirSync(ERRORS_DIR, { recursive: true });
        }
        const ts = Date.now();
        const screenshotPath = path.join(ERRORS_DIR, `error-${ts}.png`);
        await page.screenshot({ path: screenshotPath }).catch(() => {});
        appendLog(grupo.nombre, anuncio.version, `ERROR: ${err.message}`);
      }

      if (i < seleccionados.length - 1) {
        const pauseSec = randomInt(45, 120);
        await countdownPause(pauseSec);
      }
    }
  } finally {
    await context.close();
    console.log('\nProceso finalizado.');
  }
}

main().catch((err) => {
  console.error('Error fatal en publicar.js:', err);
  process.exit(1);
});
