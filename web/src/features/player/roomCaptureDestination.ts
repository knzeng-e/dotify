// Linux WebKit can present a Safari UA. Its Web Audio bridge exposes
// separate channel planes to the RTC converter. Keep the compatibility
// downmix on that outbound leg only, before connecting the source.
export function createRoomCaptureDestination(context: AudioContext) {
  const output = context.createMediaStreamDestination();
  const platform = globalThis.navigator?.platform ?? '';
  const browser = globalThis.navigator?.userAgent ?? '';
  if (/^Linux\b/i.test(platform) && /AppleWebKit\//.test(browser) && !/Chrom(?:e|ium)\/|Android/.test(browser)) {
    output.channelCount = 1;
  }
  return output;
}
