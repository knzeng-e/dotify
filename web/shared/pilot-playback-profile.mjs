/** Reject conflicting device labels at pilot entry. Profiles are still operator observations. */
export function isPilotPlaybackProfile({ surface, browser, device, os }) {
  const handheld = device === 'phone' || device === 'tablet';
  const desktop = device === 'desktop' || device === 'laptop';
  const desktopOs = ['linux', 'macos', 'windows'].includes(os);
  switch (surface) {
    case 'standalone-safari':
      return desktop && os === 'macos' && browser === 'safari';
    case 'standalone-chrome':
    case 'standalone-firefox':
      return desktop && desktopOs && surface === 'standalone-' + browser;
    case 'ios-safari':
      return handheld && os === 'ios' && browser === 'safari';
    case 'android-chrome':
      return handheld && os === 'android' && browser === 'chrome';
    case 'product-ios':
    case 'product-android':
      return handheld && surface === 'product-' + os && browser === 'product-webview';
    case 'product-desktop':
      return (desktop || device === 'product-host') && (desktopOs || os === 'product-host') && browser === 'product-webview';
    case 'product-web-gateway':
      return (
        ((desktop && desktopOs) || (handheld && (os === 'android' || os === 'ios'))) &&
        (['chrome', 'firefox', 'edge'].includes(browser) || (browser === 'safari' && (os === 'ios' || os === 'macos')))
      );
    default:
      return false;
  }
}
