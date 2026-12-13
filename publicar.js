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
const CONFIG_PATH = path.join(__dirname, 'config.json');

const DEFAULT_CONFIG = {
  photosDir: './photos-ads',
  propertyListing: {
    tipoOferta: 'Alquiler',
    tipoPropiedad: 'Casa',
    habitaciones: '1',
    banos: '1',
    precioMes: '1',
    ubicacion: 'Kintamani, Bali, Indonesia',
    metrosCuadrados: '1800'
  }
};

const IS_DRY_RUN = process.argv.includes('--dry-run');
const GRUPO_ARG = process.argv.find((a) => a.startsWith('--grupo='));
const GRUPO_FILTRO = GRUPO_ARG ? GRUPO_ARG.slice('--grupo='.length).toLowerCase() : null;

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

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    return {
      photosDir: DEFAULT_CONFIG.photosDir,
      propertyListing: { ...DEFAULT_CONFIG.propertyListing }
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return {
      photosDir: raw.photosDir || DEFAULT_CONFIG.photosDir,
      propertyListing: {
        ...DEFAULT_CONFIG.propertyListing,
        ...(raw.propertyListing || {})
      }
    };
  } catch (err) {
    console.warn(`Advertencia: no se pudo leer config.json (${err.message}). Usando valores por defecto.`);
    return {
      photosDir: DEFAULT_CONFIG.photosDir,
      propertyListing: { ...DEFAULT_CONFIG.propertyListing }
    };
  }
}

function selectAndShufflePhotos(photosDir, rotationIndex = 0) {
  const resolvedDir = path.resolve(__dirname, photosDir);
  if (!fs.existsSync(resolvedDir)) {
    throw new Error(`El directorio de fotos no existe: ${resolvedDir}`);
  }

  const validExts = new Set(['.jpg', '.jpeg', '.png', '.webp']);
  const entries = fs.readdirSync(resolvedDir, { withFileTypes: true });
  const imageFiles = entries
    .filter((entry) => entry.isFile() && validExts.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (imageFiles.length === 0) {
    throw new Error(`No se encontraron imágenes válidas (.jpg, .jpeg, .png, .webp) en: ${resolvedDir}`);
  }

  const mandatory = [];
  const variantGroups = new Map();

  for (const file of imageFiles) {
    const baseName = path.basename(file, path.extname(file));
    if (/[-_]?\d+$/.test(baseName)) {
      const normalizedKey = baseName.replace(/[-_]?\d+$/, '').replace(/_/g, '-').toLowerCase();
      if (!variantGroups.has(normalizedKey)) {
        variantGroups.set(normalizedKey, []);
      }
      variantGroups.get(normalizedKey).push(file);
    } else {
      mandatory.push(file);
    }
  }

  const selected = [...mandatory];
  for (const groupFiles of variantGroups.values()) {
    const idx = Math.abs(rotationIndex) % groupFiles.length;
    selected.push(groupFiles[idx]);
  }

  // Fisher-Yates shuffle
  for (let i = selected.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [selected[i], selected[j]] = [selected[j], selected[i]];
  }

  return selected.map((file) => path.join(resolvedDir, file));
}

async function selectDropdownOption(dialog, labelPatterns, optionText) {
  if (!optionText) return;
  const triggerCandidates = [];
  for (const pattern of labelPatterns) {
    triggerCandidates.push(
      dialog.locator(`[role="combobox"][aria-label*="${pattern}" i]`),
      dialog.locator(`div[role="button"][aria-label*="${pattern}" i]`),
      dialog.locator(`label:has-text("${pattern}")`).locator('..').locator('[role="combobox"], [role="button"]'),
      dialog.locator(`span:text-is("${pattern}")`).locator('xpath=ancestor::div[@role="button" or @role="combobox"][1]')
    );
  }

  const trigger = await findFirstVisible(triggerCandidates, 3000);
  if (!trigger) {
    console.warn(`No se encontró el selector desplegable para: ${labelPatterns.join(', ')}`);
    return;
  }

  await trigger.scrollIntoViewIfNeeded().catch(() => {});
  await trigger.click();
  await sleep(randomInt(500, 900));

  const optionCandidates = [
    dialog.page().locator(`div[role="option"]:has-text("${optionText}")`),
    dialog.page().locator(`div[role="menuitem"]:has-text("${optionText}")`),
    dialog.page().locator(`span:text-is("${optionText}")`)
  ];
  const option = await findFirstVisible(optionCandidates, 3000);
  if (option) {
    await option.click();
    await sleep(randomInt(400, 700));
  } else {
    console.warn(`No se encontró la opción "${optionText}" para ${labelPatterns[0]}.`);
    await dialog.page().keyboard.press('Escape').catch(() => {});
  }
}

async function fillInputByLabel(dialog, labelPatterns, value) {
  if (value === undefined || value === null || String(value).trim() === '') return;
  const inputCandidates = [];
  for (const pattern of labelPatterns) {
    inputCandidates.push(
      dialog.locator(`input[aria-label*="${pattern}" i]`),
      dialog.locator(`textarea[aria-label*="${pattern}" i]`),
      dialog.locator(`input[placeholder*="${pattern}" i]`),
      dialog.locator(`label:has-text("${pattern}")`).locator('input, textarea')
    );
  }

  const input = await findFirstVisible(inputCandidates, 3000);
  if (!input) {
    console.warn(`No se encontró el campo de texto para: ${labelPatterns.join(', ')}`);
    return;
  }

  await input.scrollIntoViewIfNeeded().catch(() => {});
  await input.click();
  await input.fill(String(value));
  await sleep(randomInt(300, 600));
}

async function fillLocationAutocomplete(page, dialog, locationText) {
  if (!locationText) return;
  const locCandidates = [
    dialog.locator('input[aria-label*="Ubicación" i]'),
    dialog.locator('input[aria-label*="Location" i]'),
    dialog.locator('input[placeholder*="Ubicación" i]'),
    dialog.locator('input[placeholder*="Location" i]'),
    dialog.locator('label:has-text("Ubicación") input'),
    dialog.locator('label:has-text("Location") input'),
    dialog.locator('input[role="combobox"]')
  ];
  const locInput = await findFirstVisible(locCandidates, 3000);
  if (!locInput) {
    console.warn('No se encontró el campo de Ubicación.');
    return;
  }

  await locInput.scrollIntoViewIfNeeded().catch(() => {});
  await locInput.click();
  await locInput.fill('kinta');
  await sleep(1500);

  const firstOption = await findFirstVisible([
    page.locator('[role="option"]:has-text("Kintamani, Bali, Indonesia")'),
    page.locator('li[role="option"]:has-text("Kintamani, Bali, Indonesia")'),
    page.getByText('Kintamani, Bali, Indonesia'),
    page.locator('[role="option"]:has-text("Kintamani, Bali")'),
    page.locator('ul[role="listbox"] li[role="option"]'),
    page.locator('div[role="option"]')
  ], 3000);
  if (firstOption) {
    await firstOption.click();
    await sleep(randomInt(400, 700));
  }
}

async function isolateTargetGroup(dialog, targetGroupName) {
  const targetNorm = targetGroupName.trim().toLowerCase();
  const checkboxes = dialog.locator('[role="checkbox"], input[type="checkbox"]');
  const count = await checkboxes.count();

  for (let i = 0; i < count; i++) {
    const cb = checkboxes.nth(i);
    const isVisible = await cb.isVisible().catch(() => false);
    if (!isVisible) continue;

    const rowText = await cb.evaluate((el) => {
      const row = el.closest('div[role="listitem"], label, div[role="button"], div') || el.parentElement;
      return (row ? row.innerText : '') || '';
    }).catch(() => '');

    const matchesTarget = rowText.toLowerCase().includes(targetNorm);
    const ariaChecked = await cb.getAttribute('aria-checked').catch(() => null);
    const isChecked = ariaChecked !== null ? ariaChecked === 'true' : await cb.isChecked().catch(() => false);

    if (isChecked && !matchesTarget) {
      await cb.scrollIntoViewIfNeeded().catch(() => {});
      await cb.click({ timeout: 3000 }).catch(() => {});
      await sleep(randomInt(200, 400));
    } else if (!isChecked && matchesTarget) {
      await cb.scrollIntoViewIfNeeded().catch(() => {});
      await cb.click({ timeout: 3000 }).catch(() => {});
      await sleep(randomInt(200, 400));
    }
  }
}

async function dismissDryRunDialog(page, dialog) {
  await page.keyboard.press('Escape');
  await sleep(1000);
  const discardBtn = await findFirstVisible([
    page.locator('div[role="button"]:has-text("Descartar")'),
    page.locator('div[role="button"]:has-text("Discard")'),
    page.locator('div[role="button"]:has-text("Salir")'),
    page.locator('div[role="button"]:has-text("Leave")')
  ], 1500);
  if (discardBtn) {
    await discardBtn.click();
    await sleep(800);
  }
  await dialog.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
}

async function publishStandardPost(page, trigger, grupo, anuncio, grupos) {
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
    await dismissDryRunDialog(page, dialog);
    return;
  }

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

async function publishBuySellPost(page, sellTrigger, grupo, anuncio, config, rotationIndex, grupos) {
  await sellTrigger.click();
  await sleep(randomInt(1500, 2500));

  const dialog = page.locator('div[role="dialog"]:visible').last();
  await dialog.waitFor({ state: 'visible', timeout: 8000 });

  const categoryBtn = await findFirstVisible([
    dialog.locator('span:text-is("Viviendas en venta o alquiler")'),
    dialog.locator('div[role="button"]:has-text("Viviendas en venta o alquiler")'),
    dialog.locator('span:text-is("Homes for Sale or Rent")'),
    dialog.locator('div[role="button"]:has-text("Homes for Sale or Rent")')
  ], 5000);
  if (!categoryBtn) {
    throw new Error('No se encontró la categoría "Viviendas en venta o alquiler" en el modal.');
  }
  await categoryBtn.click();
  await sleep(randomInt(1500, 2500));

  const photoPaths = selectAndShufflePhotos(config.photosDir, rotationIndex);
  const fileInput = dialog.locator('input[type="file"][accept*="image"], input[type="file"]').first();
  await fileInput.waitFor({ state: 'attached', timeout: 8000 });
  await fileInput.setInputFiles(photoPaths);
  console.log(`Subiendo ${photoPaths.length} fotos en "${grupo.nombre}"...`);
  await sleep(randomInt(2500, 4000));

  const listing = config.propertyListing || {};
  await selectDropdownOption(dialog, ['Viviendas en venta o alquiler', 'En venta o alquiler', 'For Sale or Rent', 'Tipo de oferta'], listing.tipoOferta);
  await selectDropdownOption(dialog, ['Tipo de propiedad en alquiler', 'Tipo de propiedad', 'Property type'], listing.tipoPropiedad);
  await fillInputByLabel(dialog, ['Número de habitaciones', 'Habitaciones', 'Bedrooms'], listing.habitaciones);
  await fillInputByLabel(dialog, ['Número de baños', 'Baños', 'Bathrooms'], listing.banos);
  await fillInputByLabel(dialog, ['Precio al mes', 'Precio por mes', 'Precio', 'Price per month', 'Price'], listing.precioMes);
  await fillLocationAutocomplete(page, dialog, listing.ubicacion);
  await fillInputByLabel(dialog, ['Metros cuadrados', 'Square feet', 'Square meters'], listing.metrosCuadrados);

  const descBox = await findFirstVisible([
    dialog.getByLabel(/Descripci[oó]n|Description/i),
    dialog.locator('textarea[aria-label*="Descripción" i]'),
    dialog.locator('textarea[aria-label*="Description" i]'),
    dialog.locator('label:has-text("Descripción") textarea'),
    dialog.locator('label:has-text("Description") textarea'),
    dialog.locator('textarea').last(),
    dialog.locator('div[role="textbox"][contenteditable="true"]')
  ], 3000);
  if (descBox) {
    await descBox.scrollIntoViewIfNeeded().catch(() => {});
    await descBox.click();
    await descBox.fill(anuncio.texto);
    await sleep(randomInt(1000, 2000));
  } else {
    console.warn('No se encontró el campo de Descripción.');
  }

  const nextBtn = await findFirstVisible([
    dialog.locator('div[role="button"]:has-text("Siguiente")'),
    dialog.locator('span:text-is("Siguiente")'),
    dialog.locator('div[role="button"]:has-text("Next")'),
    dialog.locator('span:text-is("Next")')
  ], 5000);
  if (!nextBtn) {
    throw new Error('No se encontró el botón "Siguiente" en el formulario de propiedad.');
  }
  await nextBtn.scrollIntoViewIfNeeded().catch(() => {});
  if (IS_DRY_RUN) {
    await page.screenshot({ path: 'debug-buysell.png' });
  }
  await nextBtn.click();
  await sleep(randomInt(2000, 3000));

  await isolateTargetGroup(dialog, grupo.nombre);

  const publishBtn = await findFirstVisible([
    dialog.locator('div[role="button"][aria-label="Publicar"]'),
    dialog.locator('div[role="button"]:has-text("Publicar")'),
    dialog.locator('span:text-is("Publicar")'),
    dialog.locator('div[role="button"][aria-label="Post"]'),
    dialog.locator('div[role="button"]:has-text("Post")'),
    dialog.locator('span:text-is("Post")')
  ], 5000);
  if (!publishBtn) {
    throw new Error('No se encontró el botón "Publicar" en la vista "Compartir en más lugares".');
  }
  await publishBtn.scrollIntoViewIfNeeded().catch(() => {});
  await sleep(randomInt(800, 1500));

  if (IS_DRY_RUN) {
    console.log(`[DRY-RUN] Listo para publicar (Compraventa) en ${grupo.nombre} (versión ${anuncio.version})`);
    await dismissDryRunDialog(page, dialog);
    return;
  }

  await publishBtn.click();
  await sleep(randomInt(6000, 8000));

  const stillOpen = await dialog.isVisible().catch(() => false);
  if (stillOpen) {
    throw new Error('El modal de publicación (Compraventa) no se cerró tras hacer clic en Publicar.');
  }

  grupo.ultima_fecha = getLocalDateString();
  grupo.ultima_version = anuncio.version;
  saveGrupos(grupos);
  appendLog(grupo.nombre, anuncio.version, 'PUBLICADO (COMPRAVENTA)');
  console.log(`Publicado correctamente (Compraventa) en "${grupo.nombre}" (versión ${anuncio.version}).`);
}

async function main() {
  if (IS_DRY_RUN) {
    console.log('=== MODO DRY-RUN ACTIVADO (no se publicará ni se guardarán cambios) ===');
  }

  const grupos = JSON.parse(fs.readFileSync(GRUPOS_PATH, 'utf8'));
  const anuncios = JSON.parse(fs.readFileSync(ANUNCIOS_PATH, 'utf8'));
  const config = loadConfig();
  let buySellRotationIndex = 0;

  const seleccionados = GRUPO_FILTRO
    ? grupos.filter((g) => g.activo && g.url && g.nombre.toLowerCase().includes(GRUPO_FILTRO))
    : selectGrupos(grupos);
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
        if (trigger) {
          await publishStandardPost(page, trigger, grupo, anuncio, grupos);
        } else {
          const sellTriggerSelectors = [
            page.locator('div[role="button"]:has-text("Vender algo")'),
            page.getByText('Vender algo', { exact: false }),
            page.locator('div[role="button"]:has-text("Sell something")'),
            page.getByText('Sell something', { exact: false })
          ];
          const sellTrigger = await findFirstVisible(sellTriggerSelectors, 4000);
          if (!sellTrigger) {
            throw new Error('No se encontró el botón para crear publicación ni "Vender algo" en el grupo.');
          }
          await publishBuySellPost(page, sellTrigger, grupo, anuncio, config, buySellRotationIndex++, grupos);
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
