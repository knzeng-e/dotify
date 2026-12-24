/** Keep Music content above the player. WebKit can resolve the root scroll
 * padding at the original text size even when the controls have grown. */
export function listeningViewportBottom() {
  const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;
  const controls = document.querySelector('.player-dock') ?? document.querySelector('.bottom-nav');
  const bounds = controls?.getBoundingClientRect();
  const bottom = innerHeight - padding;
  return bounds?.height ? Math.min(bottom, bounds.top - 12) : bottom;
}

export function revealAbovePlayer(element: Element) {
  const hidden = element.getBoundingClientRect().bottom - listeningViewportBottom();
  if (hidden > 0) window.scrollBy({ top: Math.ceil(hidden), behavior: 'instant' });
}
