// Sidebar: the "Switch profile" label behaves like the avatar.
(() => {
  const a = document.getElementById('avatar'), l = document.getElementById('avatarl');
  if (a && l) l.addEventListener('click', () => a.click());
})();
