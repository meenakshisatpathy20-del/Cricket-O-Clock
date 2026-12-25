// Real-browser checks for the awkward moments: lost signal, a login that ran out, a phone with the wrong time.
// Run with a server up: node tests/browser.cjs http://localhost:3000
const { chromium } = require('playwright');
const base = process.argv[2] ?? 'http://localhost:3000', results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`); };
const until = async (what, fn, ms = 30_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise((r) => setTimeout(r, 60)); } };
const demo = async () => (await (await fetch(`${base}/api/matches/demo`)).json()).match;
/** Just after an over began, with at least four balls until the next one locks. */
const earlyInOver = () => until('a fresh over', async () => { const m = await demo(); return !m.result && m.ballsToLock >= 4 && m.nextOver.innings === m.innings && m; }, 90_000);

(async () => {
  const browser = await chromium.launch();
  const open = async (shiftHours = 0) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage(), errors = [], notices = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (shiftHours) await page.addInitScript((ms) => { const D = Date, now = D.now.bind(D); window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [now() + ms])); } static now() { return now() + ms; } }; }, shiftHours * 3_600_000);
    await page.goto(base); await page.waitForSelector('[data-testid=score]');
    await page.click('[aria-label="Join or log in"]'); await page.click('text=Play as a guest'); await page.waitForSelector('[aria-label^="Your account"]');
    return { context, page, errors, said: async () => { notices.push(...await page.locator('header [role=status] p').allInnerTexts()); return notices.join(' '); }, live: () => until('live', () => page.locator('.live-dot:not(.off)').count()) };
  };

  const jobs = {
    'analytics events': async () => {
      const f = await open(); await f.live(); await f.page.evaluate(() => { window.seen = []; window.gtag = (_, name, data) => window.seen.push([name, data]); });
      await f.page.click('nav a:has-text("Card")'); await f.page.waitForSelector('text=Squads'); await f.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await f.page.waitForTimeout(300);
      await f.page.click('nav a:has-text("Live")'); await f.page.click('button.chip:text-is("Wickets")');
      const seen = await f.page.evaluate(() => window.seen), has = (n, k, v) => seen.some(([name, d]) => name === n && d[k] === v);
      check('navigation, scroll depth and filter events fire', has('nav_click', 'label', 'Card') && has('scroll_depth', 'percent', 100) && has('filter_commentary', 'filter', 'Wickets'), JSON.stringify(seen));
      return { errors: f.errors };
    },
    'a prediction made offline arrives in time': async () => {
      const f = await open(); await f.live(); await f.page.waitForSelector('.pick:not([disabled])'); await earlyInOver();
      await f.context.setOffline(true);
      await f.page.locator('.pick').nth(1).click(); await f.page.waitForSelector('text=Saved on this phone');
      await f.page.waitForTimeout(1500); await f.context.setOffline(false);
      const said = await until('an answer', async () => { const s = await f.said(); return /arrived in time|doesn’t count/.test(s) && s; });
      const saved = await f.page.evaluate(async () => (await (await fetch('/api/matches/demo/predictions', { headers: { authorization: `Bearer ${JSON.parse(localStorage.getItem('coc:session')).token}` } })).json()).predictions);
      check('an offline prediction sent before its over is saved, once', /arrived in time/.test(said) && saved.length === 1, said); return { said, errors: f.errors };
    },
    'login ran out': async () => {
      const f = await open(); await f.live();
      await f.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('coc:session')); s.token = s.token.slice(0, -6) + 'AAAAAA'; localStorage.setItem('coc:session', JSON.stringify(s)); });
      await f.page.reload(); await f.page.waitForSelector('[data-testid=score]');
      await f.page.waitForSelector('dialog[open] >> text=Join the crowd', { timeout: 20_000 });
      check('an expired login says so and offers to log in', /login has run out/.test(await f.said()));
      await f.page.click('text=Play as a guest'); await f.page.waitForSelector('[aria-label^="Your account"]');
      check('the match never stopped', await f.live() > 0); return { errors: f.errors };
    },
    'vote, shirt and card': async () => {
      const f = await open(); await f.live(); await f.page.click('nav a:has-text("Card")');
      const pick = f.page.locator('section:has(#player-title) button');
      await until('a performer', async () => (await pick.count()) > 0 && !(await demo()).result, 60_000);
      await pick.first().click(); await f.page.waitForSelector('text=Your vote');
      check('a player of the match vote is saved', true);
      await f.page.click('[aria-label^="Your account"]'); await f.page.selectOption('dialog[open] select', 'IND'); await f.page.fill('dialog[open] input[type=number]', '18'); await f.page.click('text=Wear it');
      await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('coc:session')).user.shirt === 'IND-18');
      check('the Selector badge is won', await f.page.locator('dialog[open] li:has-text("Selector") >> text=Won').count() === 1);
      if (process.env.SHOTS) await f.page.screenshot({ path: `${process.env.SHOTS}/card.png` });
      await f.page.keyboard.press('Escape'); await f.page.click('nav a:has-text("Chat")'); await f.page.fill('[aria-label="Your message"]', 'Come on!'); await f.page.click('form button.btn');
      await f.page.waitForSelector('[role=log] li:has-text("Come on!") >> text=18');
      check('the shirt shows in chat', true);
      if (process.env.SHOTS) { await f.page.click('nav a:has-text("Card")'); await f.page.locator('#player-title').scrollIntoViewIfNeeded(); await f.page.screenshot({ path: `${process.env.SHOTS}/vote.png` }); }
      for (const width of [320, 1280]) { await f.page.setViewportSize({ width, height: 850 }); check(`no sideways scrolling at ${width}`, await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
      return { errors: f.errors };
    },
    ...Object.fromEntries([-5, 5].map((h) => [`phone clock ${h} hours wrong`, async () => {
      const f = await open(h); await f.live();
      const m = await earlyInOver(); await f.page.locator('.pick').nth(0).click(); await f.page.waitForSelector('text=Locked in');
      const mine = await f.page.evaluate(async () => (await (await fetch('/api/matches/demo/predictions', { headers: { authorization: `Bearer ${JSON.parse(localStorage.getItem('coc:session')).token}` } })).json()).predictions);
      check(`clock ${h}h: the server chose the right over`, mine[0].over >= m.nextOver.over && mine.length === 1);
      // The TV delay compares phone time with server time, so it is the first thing a wrong clock would break.
      const seq = () => f.page.evaluate(() => JSON.parse(localStorage.getItem('coc:match:demo')).state.seq), a = await seq();
      const grew = await until('new balls', async () => (await seq()) >= a + 2);
      check(`clock ${h}h: balls keep arriving`, grew); return { errors: f.errors };
    }])),
  };
  for (const [how, act] of [['refuses', (ws) => ws.close()], ['never answers', () => {}]]) jobs[`a network that ${how} live connections`] = async () => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errors = [], seen = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.routeWebSocket(/\/ws/, act);
    const from = Math.max(0, (await demo()).lastSeq - 1);
    await page.goto(base);
    const score = () => page.locator('header [data-testid=score]').getAttribute('aria-label');
    const seq = () => page.evaluate(() => JSON.parse(localStorage.getItem('coc:match:demo') ?? 'null')?.state.seq ?? 0);
    // The score on the page must always be one the server really had, never an empty card.
    const end = Date.now() + 16_000;
    while (Date.now() < end) { seen.push(await score()); await page.waitForTimeout(300); }
    const { balls } = await (await fetch(`${base}/api/matches/demo/balls?since=${from}`)).json(), real = new Set(balls.map((b) => `${b.score.runs} for ${b.score.wickets}`));
    check(`${how}: only real scores are shown`, seen.every((s) => real.has(s)), `${[...new Set(seen)]} not in ${[...real]}`);
    check(`${how}: it is live anyway`, await page.locator('.live-dot:not(.off)').count() > 0 && !await page.locator('text=lost signal').count());
    const a = await seq(); check(`${how}: balls keep arriving`, await until('new balls', async () => (await seq()) >= a + 3, 14_000).catch(() => false));
    return { errors };
  };
  // Side by side: each has its own browser window and account.
  await Promise.all(Object.entries(jobs).map(async ([name, job]) => {
    try { const r = await job(); if (r.said) console.log(`     ${r.said.match(/[^.]*(arrived in time|doesn’t count)\./)?.[0].trim()}`); check(`${name}: no page errors`, r.errors.length === 0, r.errors.join('; ')); } catch (err) { check(name, false, err.message.slice(0, 300)); }
  }));
  await browser.close();
  console.log(`${results.filter(Boolean).length} of ${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
