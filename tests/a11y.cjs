// Checks every screen with axe (WCAG A and AA) in both themes. Run with a server up: node tests/a11y.cjs http://localhost:3000
const { chromium } = require('playwright');
const axe = require.resolve('axe-core/axe.min.js');
(async () => {
  const base = process.argv[2] ?? 'http://localhost:3000', browser = await chromium.launch(), found = new Map();
  let screens = 0;
  await Promise.all(['night', 'day'].map(async (theme) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage();
    await page.addInitScript((t) => localStorage.setItem('coc:theme', t), theme);
    const check = async (name) => {
      await page.addScriptTag({ path: axe });
      const r = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
      screens++;
      for (const v of r.violations) for (const n of v.nodes) found.set(`${v.id} | ${n.html.slice(0, 130)}`, `${name}: ${(n.any[0]?.message ?? v.help).slice(0, 200)}`);
    };
    await page.goto(base); await page.waitForSelector('[data-testid=score]'); await page.waitForTimeout(3000);
    for (const tab of ['Live', 'Card', 'Chat', 'Ask', 'Ranks']) { await page.click(`nav a:has-text("${tab}")`); await page.waitForTimeout(200); await check(`${theme} ${tab}`); }
    await page.click('nav a:has-text("Live")');
    for (const view of ['Stadium', 'My seat']) { await page.click(`button:text-is("${view}")`); await page.waitForTimeout(300); await check(`${theme} ${view}`); }
    await page.click('button:has-text("Play this ball")'); await page.waitForTimeout(200); await check(`${theme} play this ball`); await page.keyboard.press('Escape');
    await page.click('.if-only >> nth=0'); await page.click('dialog[open] .chip >> nth=0'); await page.waitForTimeout(1500); await check(`${theme} if only`); await page.keyboard.press('Escape');
    await page.click('button:has(.live-dot)'); await page.waitForTimeout(200); await check(`${theme} connection`); await page.keyboard.press('Escape');
    await page.click('[aria-label="Join or log in"]'); await check(`${theme} login`);
    await page.click('text=Play as a guest'); await page.waitForTimeout(900); await page.click('[aria-label^="Your account"]'); await page.waitForSelector('text=Hat-trick'); await check(`${theme} player card`);
    for (const p of ['/proof', '/updates', '/finals']) { await page.goto(base + p); await page.waitForTimeout(800); await check(theme + p); }
  }));
  await browser.close();
  for (const [k, v] of found) console.log(`${k}\n   ${v}`);
  console.log(`${screens} screens checked, ${found.size} problems`);
  process.exit(found.size ? 1 : 0);
})();
