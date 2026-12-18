/**
 * La estantería de carpetas se desliza en horizontal hasta la última carpeta
 * (antes la balda crecía con su contenido y no se podía llegar a la sexta).
 * Uso: npm run build && node e2e/shelf-scroll.mjs
 */
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const BASE = 'http://localhost:4181';
let failures = 0;
const check = (cond, msg) => (console.log(`${cond ? '✔' : '✘'} ${msg}`), cond || failures++);
const server = spawn('npx', ['vite', 'preview', '--port', '4181', '--strictPort'], { cwd: join(here, '..'), stdio: 'pipe', detached: true });
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('preview no arrancó')), 20000);
  server.stdout.on('data', (d) => String(d).includes('4181') && (clearTimeout(t), resolve()));
});
const browser = await chromium.launch();
try {
  for (const [path, name] of [['/telefono/expedientes', 'pareja'], ['/archivo', 'archivo']]) {
    const ctx = await browser.newContext({ ...devices['iPhone 15 landscape'], viewport: { width: 852, height: 393 } });
    const p = await ctx.newPage();
    await p.goto(BASE + path);
    const ul = p.locator('ul').filter({ has: p.locator('li') }).first();
    await ul.waitFor();
    await p.waitForTimeout(800);
    const m = await ul.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, vw: innerWidth, doc: document.documentElement.scrollWidth }));
    check(m.cw <= m.vw, `${name}: la balda cabe en la pantalla (${m.cw}px de ${m.vw}px)`);
    check(m.sw > m.cw, `${name}: hay más carpetas que pantalla (${m.sw}px)`);
    const last = ul.locator(':scope > li').last();
    await ul.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await p.waitForTimeout(500);
    const lb = await last.boundingBox();
    check(lb && lb.x + lb.width <= m.vw + 2 && lb.x >= 0, `${name}: deslizando se llega a la última carpeta`);
    await p.screenshot({ path: join(here, '__screens__', `shelf-${name}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  process.kill(-server.pid);
}
process.exit(failures ? 1 : 0);
