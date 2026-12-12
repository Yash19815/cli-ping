async (page) => {
  const browser = page.context().browser();
  const results = [];
  for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme: theme });
      const test = await context.newPage();
      const errors = [];
      const mediaRequests = [];
      test.on('pageerror', error => errors.push(error.message));
      test.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      test.on('request', request => { if (/\.(mp4|webm)(\?|$)/.test(request.url())) mediaRequests.push(request.url()); });
      await test.goto('http://127.0.0.1:8765/');
      await test.evaluate(() => document.fonts.ready);
      await test.getByRole('button', { name: 'Play The Waiting Game, a 39-second film with sound' }).focus();
      const state = await test.evaluate(() => {
        const video = document.getElementById('launch-video');
        const box = video.getBoundingClientRect();
        const button = document.getElementById('launch-play');
        return {
          width: innerWidth, theme: document.documentElement.dataset.theme,
          overflow: document.documentElement.scrollWidth > innerWidth,
          sections: [...document.querySelectorAll('main > section')].slice(0, 3).map(section => section.id),
          videoRatio: box.width / box.height, paused: video.paused, currentTime: video.currentTime,
          preload: video.preload, controls: video.controls, inline: video.playsInline,
          focusVisible: button.matches(':focus-visible'), outline: getComputedStyle(button).outlineStyle,
          hero: !!document.getElementById('hero-terminal'), demo: !!document.getElementById('interactive-demo')
        };
      });
      await test.locator('#launch-film').screenshot({ path: `brag-output/evidence/site-${width}-${theme}.png` });
      let accessibility;
      if ((width === 360 && theme === 'light') || (width === 1440 && theme === 'dark')) {
        await test.addScriptTag({ path: 'brag-output/validation/node_modules/axe-core/axe.min.js' });
        accessibility = await test.evaluate(async () => {
          const report = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] } });
          return { violations: report.violations, passes: report.passes.length, incomplete: report.incomplete.map(item => ({ id: item.id, impact: item.impact, targets: item.nodes.map(node => node.target) })) };
        });
      }
      results.push({ ...state, mediaRequests, errors, accessibility });
      await context.close();
    }
  }
  return results;
}
