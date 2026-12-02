// End-to-end check of the AllDebrid add-on inside the harness, with api.alldebrid.com mocked.
// Run: ADDON_DIR=dist-alldebrid node harness/mock-server.js & node harness/test-alldebrid.js harness/shot-ad.png
const { chromium } = require('/opt/node22/lib/node_modules/playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 400, height: 1500 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

  const calls = [];
  let pinPolls = 0;
  let uploaded = false;
  await page.route('https://api.alldebrid.com/**', async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(req.url());
    calls.push(`${req.method()} ${url.pathname}${url.search.replace('agent=wako-alldebrid&', '').replace('agent=wako-alldebrid', '')} ${req.postData() || ''} auth=${req.headers()['authorization'] || '-'}`);
    const ok = (data) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ status: 'success', data }) });
    const p = url.pathname;
    if (p === '/v4.1/pin/get') return ok({ pin: 'ABCD', check: 'chk', expires_in: 600, user_url: 'https://alldebrid.com/pin/?pin=ABCD' });
    if (p === '/v4/pin/check') return ok(++pinPolls >= 2 ? { activated: true, apikey: 'secret-key' } : { activated: false });
    if (p === '/v4/user') return ok({ user: { username: 'abdel', isPremium: true } });
    if (p === '/v4.1/magnet/status') {
      const magnets = [
        { id: 1, filename: 'Inception.2010.1080p.BluRay.x264', size: 9e9, status: 'Ready', statusCode: 4, uploadDate: 3 },
        { id: 2, filename: 'Breaking.Bad.S02.1080p.WEB-DL', size: 3e10, status: 'Ready', statusCode: 4, uploadDate: 2 },
        { id: 3, filename: 'The.Godfather.1972.2160p', size: 5e10, status: 'Downloading', statusCode: 1, uploadDate: 1 },
      ];
      if (uploaded) magnets.push({ id: 4, filename: 'Absent.2020.720p', size: 1e9, status: 'Ready', statusCode: 4, uploadDate: 4 });
      return ok({ magnets });
    }
    if (p === '/v4/magnet/files') {
      const ids = url.searchParams.getAll('id[]');
      const all = {
        1: [{ n: 'Inception.2010.1080p.mkv', s: 9e9, l: 'https://alldebrid.com/f/inc' }, { n: 'sample.mkv', s: 1e7, l: 'https://alldebrid.com/f/s' }],
        2: [{ n: 'Season 2', e: [
          { n: 'Breaking.Bad.S02E03.1080p.mkv', s: 2e9, l: 'https://alldebrid.com/f/bb203' },
          { n: 'Breaking.Bad.S02E04.1080p.mkv', s: 2e9, l: 'https://alldebrid.com/f/bb204' } ] }],
        4: [{ n: 'Absent.2020.720p.mkv', s: 1e9, l: 'https://alldebrid.com/f/abs' }],
      };
      return ok({ magnets: ids.map((id) => ({ id, files: all[id] || [] })) });
    }
    if (p === '/v4/link/unlock') {
      const link = new URLSearchParams(req.postData() || '').get('link');
      return ok({ link: `https://dl.alldebrid.com/dl/${link.split('/').pop()}/video.mkv`, filename: 'video.mkv' });
    }
    if (p === '/v4/magnet/upload') {
      uploaded = true;
      return ok({ magnets: [{ id: 4, name: 'Absent.2020.720p', ready: true }] });
    }
    return route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
  await page.route('https://alldebrid.com/pin/**', (r) => r.fulfill({ status: 200, body: 'pin page' }));

  await page.goto('http://localhost:8099/?manifest=http://localhost:8099/addon/manifest.json');
  await page.waitForFunction(() => window.harnessLoaded, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const buttons = async () => (await page.locator('.ad-play').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  console.log('before sign-in:', await buttons());

  await page.getByText('Se connecter avec AllDebrid').click();
  await page.waitForSelector('.pin-code');
  console.log('pin shown:', await page.locator('.pin-code').innerText());
  await page.getByText('Connecté en tant que').waitFor({ timeout: 20000 });
  console.log('settings:', (await page.locator('.ad-settings').innerText()).replace(/\s+/g, ' ').slice(0, 200));

  await page.waitForFunction(() => ![...document.querySelectorAll('.ad-play')].some((b) => /Recherche/.test(b.textContent)), null, { timeout: 30000 });
  await page.waitForTimeout(800);
  console.log('after sign-in:', await buttons());
  await page.screenshot({ path: process.argv[2] || 'shot-ad.png', fullPage: true });

  // Play Inception (single file): unlock, then wako's "open with" sheet
  await page.locator('.ad-play').first().click();
  await page.waitForSelector('ion-action-sheet');
  await page.waitForTimeout(800);
  console.log('open-with sheet:', (await page.locator('ion-action-sheet').innerText()).replace(/\s+/g, ' | '));
  await page.keyboard.press('Escape');
  await page.locator('ion-action-sheet').evaluate((e) => e.dismiss()).catch(() => {});
  await page.waitForTimeout(500);

  // Add a magnet for the missing movie (4th button)
  await page.locator('.ad-play').nth(3).click();
  await page.waitForSelector('ion-alert');
  await page.locator('ion-alert input').fill('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567');
  await page.screenshot({ path: (process.argv[2] || 'shot-ad.png').replace('.png', '-alert.png') });
  await page.locator('ion-alert button', { hasText: 'Ajouter' }).click();
  await page.waitForTimeout(2000);
  console.log('after add:', await buttons());

  console.log('api calls:\n  ' + calls.join('\n  '));
  console.log('errors:', errors);
  await browser.close();
})();
