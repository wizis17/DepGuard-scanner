// Runs before the page is drawn (loaded in <head>, not as a module), so a saved Light or Dark
// choice never flashes in the other theme. "System" is stored as nothing. Kept as its own file
// because a security policy may forbid inline scripts. The app does the same in src/theme.ts.
try {
  var saved = localStorage.getItem('depguard-theme')
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved
} catch {
  // Storage blocked (private window, settings): follow the system.
}
