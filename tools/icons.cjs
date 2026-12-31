const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(), p = await b.newPage();
  for (const [f, s, r, k] of [['icon-192', 192, 22, 1], ['icon-512', 512, 22, 1], ['maskable-512', 512, 0, .78]]) {
    await p.setViewportSize({ width: s, height: s });
    await p.setContent(`<style>*{margin:0}</style><svg width="${s}" height="${s}" viewBox="0 0 100 100"><rect width="100" height="100" rx="${r}" fill="#5b36d6"/><g transform="translate(50 50) scale(${k}) translate(-50 -50)"><circle cx="50" cy="38" r="20" fill="#fff"/><path d="M14 92c2-22 17-30 36-30s34 8 36 30z" fill="#fff"/><path d="M43 34c0-9 14-9 14-1 0 6-7 6-7 11" fill="none" stroke="#5b36d6" stroke-width="4.5" stroke-linecap="round"/><circle cx="50" cy="51" r="2.8" fill="#5b36d6"/></g></svg>`);
    await p.screenshot({ path: `docs/icons/${f}.png`, omitBackground: true }); }
  await b.close(); })();
