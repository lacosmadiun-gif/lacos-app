/**
 * Keyboard compensation boot file.
 * Listens to visualViewport resize (fires when soft keyboard shows/hides)
 * and sets --keyboard-height CSS variable on :root.
 * All bottom sheets (.sheet-wrap) use this var to push their content up.
 */
export default function () {
  const vvp = window.visualViewport;
  if (!vvp) return;

  function onResize() {
    const kh = Math.max(0, window.innerHeight - vvp.height);
    document.documentElement.style.setProperty('--keyboard-height', kh + 'px');
  }

  vvp.addEventListener('resize', onResize);
}
