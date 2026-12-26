// Runs before the page is drawn, so the chosen design doesn't flash up late. src/look.ts has the same rules.
// The page starts with a plain version for readers without JavaScript. Everyone else goes straight to the app.
var page = document.documentElement;
page.dataset.js = '';
try {
  if (localStorage.getItem('smallest-ask:look') === 'office') {
    var tone = localStorage.getItem('smallest-ask:tone');
    var dark = tone === 'dark' || (tone !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    page.dataset.look = 'office';
    page.dataset.tone = dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]').content = dark ? '#181818' : '#ffffff';
  }
  if (localStorage.getItem('smallest-ask:still') === 'yes') page.dataset.still = 'yes';
} catch (error) { /* Storage is blocked, so the usual design is used. */ }
