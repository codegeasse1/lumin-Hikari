// Sidebar: the "Switch profile" label behaves like the avatar; mark macOS for traffic-light spacing.
(() => {
  try { if (/Mac/i.test(navigator.platform || navigator.userAgent)) document.documentElement.classList.add('is-mac'); } catch {}
  const a = document.getElementById('avatar'), l = document.getElementById('avatarl');
  if (a && l) l.addEventListener('click', () => a.click());
})();
