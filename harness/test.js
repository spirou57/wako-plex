// End-to-end check of the add-on inside the harness, with plex.tv mocked.
const { chromium } = require('/opt/node22/lib/node_modules/playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 400, height: 1400 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  let pinPolls = 0;
  await page.route('https://plex.tv/**', async (route) => {
    const url = route.request().url();
    const ok = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (url.includes('/pins?')) return ok({ id: 42, code: 'WAKO' });
    if (url.includes('/pins/42')) return ok(++pinPolls >= 2 ? { authToken: 'user-token' } : {});
    if (url.endsWith('/user')) return ok({ username: 'abdel' });
    if (url.includes('/resources'))
      return ok([
        { name: 'Player', provides: 'player', clientIdentifier: 'p1' },
        {
          name: 'Maison', provides: 'server', clientIdentifier: 'srv1', accessToken: 'server-token',
          connections: [
            { uri: 'http://10.255.255.1:32400', local: false, relay: true },
            { uri: 'http://localhost:8099', local: true, relay: false },
          ],
        },
      ]);
    return route.fulfill({ status: 404 });
  });
  await page.route('https://plex.tv/link', (r) => r.fulfill({ status: 200, body: 'link page' }));

  await page.goto('http://localhost:8099/');
  await page.waitForFunction(() => window.harnessLoaded, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const buttons = async () => (await page.locator('.plex-play').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  console.log('before sign-in:', await buttons());

  // Sign in from the settings component
  await page.getByText('Se connecter avec Plex').click();
  await page.waitForSelector('.pin-code');
  console.log('pin shown:', await page.locator('.pin-code').innerText());
  await page.getByText('Serveur accessible').waitFor({ timeout: 20000 });
  console.log('connection:', (await page.locator('.plex-settings').innerText()).replace(/\s+/g, ' '));

  // The buttons in "not configured" state open the settings modal; here, just re-run their search by clicking
  await page.reload();
  await page.waitForFunction(() => window.harnessLoaded, null, { timeout: 20000 });
  await page.waitForFunction(() => ![...document.querySelectorAll('.plex-play')].some((b) => /Recherche/.test(b.textContent)), null, { timeout: 30000 });
  console.log('after sign-in:', await buttons());
  await page.screenshot({ path: process.argv[2] || 'shot.png', fullPage: true });

  // Play Inception: version sheet, then wako's "open with" sheet
  await page.locator('.plex-play').first().click();
  await page.waitForSelector('ion-action-sheet');
  await page.waitForTimeout(600);
  console.log('version sheet:', (await page.locator('ion-action-sheet').innerText()).replace(/\s+/g, ' | '));
  await page.screenshot({ path: (process.argv[2] || 'shot.png').replace('.png', '-sheet.png') });
  await page.locator('ion-action-sheet button').first().click();
  await page.waitForTimeout(1200);
  const sheets = await page.locator('ion-action-sheet').allInnerTexts();
  console.log('open-with sheet:', sheets.map((s) => s.replace(/\s+/g, ' | ')));
  await page.screenshot({ path: (process.argv[2] || 'shot.png').replace('.png', '-openwith.png') });

  const log = await (await page.request.get('http://localhost:8099/__log')).json();
  console.log('plex requests:', log.length, [...new Set(log.map((l) => l.split('?')[0]))]);
  console.log('errors:', errors);
  await browser.close();
})();
