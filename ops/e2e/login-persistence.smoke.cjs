const { chromium } = require('../../server/node_modules/playwright');

const BASE_URL = (process.env.E2E_BASE_URL || 'https://office.speednetkhulna.com').replace(/\/$/, '');
const IDENTIFIER = process.env.E2E_LOGIN_IDENTIFIER;
const PASSWORD = process.env.E2E_LOGIN_PASSWORD;
const hasCredentials = Boolean(IDENTIFIER && PASSWORD);

async function openLogin(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel(/phone number or email|ফোন নম্বর|phone, email or id/i).waitFor();
  return errors;
}

async function login(page, { keepSignedIn, rememberId }) {
  await page.locator('#phone').fill(IDENTIFIER);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#rememberMe').setChecked(rememberId);
  await page.locator('#keepSignedIn').setChecked(keepSignedIn);
  await page.getByRole('button', { name: /log in|লগইন/i }).click();
  await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 30000, waitUntil: 'domcontentloaded' });
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const report = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
    if (!ok) failures.push(name);
  };

  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const pageErrors = await openLogin(page);

    const rememberLabel = await page.getByText('Remember my login ID', { exact: true }).count();
    const persistentLabel = await page.getByText(/Keep me signed in on this browser/i).count();
    report('Login page loads with both independent options', rememberLabel === 1 && persistentLabel === 1);
    report('Login fields and checkboxes are present', await page.locator('#phone').count() === 1
      && await page.locator('#password').count() === 1
      && await page.locator('#rememberMe').count() === 1
      && await page.locator('#keepSignedIn').count() === 1);
    report('No uncaught page errors on login page', pageErrors.length === 0, pageErrors.join('; '));

    if (!hasCredentials) {
      console.log('SKIP authenticated scenarios — configure E2E_LOGIN_IDENTIFIER and E2E_LOGIN_PASSWORD in GitHub Actions secrets to enable them.');
    } else {
      await login(page, { keepSignedIn: false, rememberId: true });
      const savedId = await page.evaluate(() => localStorage.getItem('rememberedPhone'));
      report('Remember login ID stores identifier only', savedId === IDENTIFIER);
      let cookies = await context.cookies(BASE_URL);
      const authCookies = cookies.filter(cookie => /token|auth|session/i.test(cookie.name));
      report('Session-only login issues an auth cookie', authCookies.length > 0);
      report('Session-only auth cookie has no persistent expiry',
        authCookies.length > 0 && authCookies.every(cookie => cookie.expires === -1),
        authCookies.map(cookie => `${cookie.name}=${cookie.expires}`).join(', '));

      await page.reload({ waitUntil: 'domcontentloaded' });
      report('Session-only session survives page refresh', !new URL(page.url()).pathname.endsWith('/login'));

      await context.close();

      const persistentContext = await browser.newContext();
      const persistentPage = await persistentContext.newPage();
      await openLogin(persistentPage);
      await login(persistentPage, { keepSignedIn: true, rememberId: false });
      cookies = await persistentContext.cookies(BASE_URL);
      const persistentCookies = cookies.filter(cookie => /token|auth|session/i.test(cookie.name));
      const persistent = persistentCookies.length > 0
        && persistentCookies.some(cookie => cookie.expires > Math.floor(Date.now() / 1000));
      report('Keep me signed in issues a persistent auth cookie (expiry in future)',
        persistent,
        persistentCookies.map(cookie => `${cookie.name}=${cookie.expires}`).join(', '));

      await persistentPage.reload({ waitUntil: 'domcontentloaded' });
      report('Persistent session survives page refresh',
        !new URL(persistentPage.url()).pathname.endsWith('/login'));
      report('Remember ID remains off when only persistent session is selected',
        await persistentPage.evaluate(() => localStorage.getItem('rememberedPhone')) === null);
      await persistentContext.close();
    }
  } catch (error) {
    console.error(error.stack || error);
    failures.push('Unhandled E2E exception');
  } finally {
    await browser.close();
  }

  if (failures.length) {
    console.error(`\n${failures.length} browser check(s) failed: ${failures.join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log('\nAll enabled browser checks passed.');
  }
})();
