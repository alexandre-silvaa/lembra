/** iPhone, iPad e iPod (inclui o iPadOS que se apresenta como Mac com tela de toque). */
export function isIos(ua: string = navigator.userAgent): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}

/** App aberto pelo ícone da tela de início (instalado), não pelo navegador. */
export function isStandalone(): boolean {
  const iosFlag = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const displayMode = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return iosFlag || displayMode;
}

export function supportsPush(): boolean {
  return 'serviceWorker' in navigator && typeof PushManager !== 'undefined' && typeof Notification !== 'undefined';
}
