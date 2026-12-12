async (page) => {
  const browser = page.context().browser();
  const results = [];
  for (const width of [390, 1440]) {
    for (const label of ['baseline', 'launch']) {
      for (let run = 1; run <= 3; run++) {
        const context = await browser.newContext({ viewport: { width, height: 1000 } });
        const test = await context.newPage();
        await test.addInitScript(() => {
          window.filmMetrics = { cls: 0, lcp: 0 };
          new PerformanceObserver(list => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.filmMetrics.cls += entry.value; }).observe({ type: 'layout-shift', buffered: true });
          new PerformanceObserver(list => { window.filmMetrics.lcp = list.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
        });
        await test.goto(`http://127.0.0.1:${label === 'baseline' ? 8766 : 8765}/`);
        await test.evaluate(() => document.fonts.ready);
        await test.waitForTimeout(300);
        results.push(await test.evaluate(({ label, run }) => {
          const resources = performance.getEntriesByType('resource');
          return { label, run, width: innerWidth, ...window.filmMetrics, transferBytes: resources.reduce((sum, resource) => sum + resource.transferSize, 0) + performance.getEntriesByType('navigation')[0].transferSize, requests: resources.length + 1, mediaRequests: resources.filter(resource => /\.(mp4|webm)(\?|$)/.test(resource.name)).length, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, longTasks: performance.getEntriesByType('longtask').length };
        }, { label, run }));
        await context.close();
      }
    }
  }
  return results;
}
