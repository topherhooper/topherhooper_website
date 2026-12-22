// If the page's script fails before it has drawn anything, say so instead of leaving the page blank.
// This is a plain script, loaded first, so it also hears about a script that could not be loaded.
function failed() {
  if (document.documentElement.dataset.family) return; // drawn: the tree is there to use
  const say = document.getElementById('say');
  say.textContent = 'The tree didn’t open. Reload the page to try again.';
  say.hidden = false;
}
addEventListener('error', failed);
addEventListener('unhandledrejection', failed);
