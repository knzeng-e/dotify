import '../styles/lagon-preview.css';

const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
const touchIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
if (icon) icon.href = new URL('../assets/lagon/icon.svg', import.meta.url).href;
if (touchIcon) touchIcon.href = new URL('../assets/lagon/apple-touch-icon.png', import.meta.url).href;
document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#090e16');
