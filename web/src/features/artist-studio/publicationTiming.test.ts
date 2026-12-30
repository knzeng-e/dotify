import { afterEach, describe, expect, it, vi } from 'vitest';
import { startPublicationTiming } from './publicationTiming';
const root = 'bafykbzacec2bpys6cfd23kbnvg4p7fidf6laimhd5afshs32sgilt74gkybhw';
const compact = 'dotify:enc:v3:key-v2:bulletin-pack-v1://' + root;
const classic = 'dotify:enc:v3:key-v2:ipfs://' + root;
const build = { sha: 'ab'.repeat(20), config: 'bd'.repeat(32), product: '[0, 1, 25]' };

function attempt({
  clock = [50, 70, 100, 150, 300, 370, 400, 410, 660, 690, 76000],
  fixture = false,
  ref = compact,
  serial = true,
  cover = true,
  uploads = 1
} = {}) {
  const meter = startPublicationTiming(fixture, () => clock.shift() ?? NaN);
  meter.mark('prepared');
  for (let n = 0; n < uploads; n++) {
    meter.transfer('send');
    meter.transfer('accepted');
  }
  meter.mark('audio');
  if (cover && uploads) meter.postingCover();
  meter.assets(ref, cover, serial);
  meter.mark('details');
  meter.mark('approval');
  meter.mark('submitted');
  meter.mark('confirmed');
  meter.checkingCatalog();
  meter.checkingCatalog();
  const result = meter.visible();
  return { meter, result, data: result && JSON.parse(result.details.find(fact => fact.copyValue)!.copyValue!) };
}

describe('opt-in publication timings', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('only exports durations from publish to the matching catalog observation and a public build stamp', () => {
    vi.stubEnv('VITE_DOTIFY_BUILD_CLEAN', 'true');
    vi.stubEnv('VITE_DOTIFY_BUILD_SHA', build.sha);
    vi.stubEnv('VITE_DOTIFY_BUILD_CONFIG_DIGEST', build.config);
    vi.stubEnv('VITE_DOTIFY_PRODUCT_APP_VERSION', build.product);
    const { result, data, meter } = attempt();
    expect(data).toEqual({
      schema: 'dotify-publication-v1',
      source: 'studio',
      build,
      layout: 'rendition-pack-v1',
      audio: 'posted',
      cover: 'posted',
      serial: true,
      checks: 2,
      ms: {
        prepare: 20,
        transfer: 50,
        audio: 230,
        cover: 70,
        assets: 300,
        details: 30,
        service: 10,
        approval: 250,
        confirmation: 30,
        catalog: 75310,
        total: 75950
      }
    });
    expect(result?.total).toEqual({ label: 'Time to publish', value: '1:16', presentation: 'measurement' });
    expect(JSON.stringify(result)).not.toContain(root);
    expect(meter.visible()).toBeNull();
    vi.stubEnv('VITE_DOTIFY_BUILD_CONFIG_DIGEST', 'private');
    expect(attempt().data.build).toBeNull();
  });
  it('distinguishes prepared assets, missing art, repeated POSTs and simulated parallel work', () => {
    const cached = attempt({ uploads: 0 });
    expect(cached.data).toMatchObject({ audio: 'prepared', cover: 'prepared', ms: { transfer: null } });
    expect(attempt({ cover: false }).data).toMatchObject({ cover: 'none', ms: { cover: null } });
    const repeated = attempt({ uploads: 2, clock: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] });
    expect(repeated.data).toMatchObject({ audio: 'retried', ms: { transfer: null } });
    const demo = attempt({ fixture: true, serial: false, uploads: 0, ref: classic });
    expect(demo.data).toMatchObject({ source: 'fixture', layout: 'unixfs-files-v1', ms: { audio: null, cover: null, transfer: null, assets: 80 } });
    expect(demo.result?.details.map(f => f.label)).toContain('Music and cover');
  });
  it('omits incomplete attempts, invalid clocks and unrecognized layouts', () => {
    expect(attempt({ ref: 'arbitrary' }).result).toBeNull();
    expect(attempt({ clock: [1, 2, 3, 4, 1, 6, 7, 8, 9, 10, 11] }).result).toBeNull();
    expect(attempt({ clock: [] }).result).toBeNull();
    const partial = startPublicationTiming(false);
    partial.assets(compact, true, true);
    expect(partial.visible()).toBeNull();
  });
  it('never promotes an unaccepted or reversed request to a successful transfer', () => {
    expect(attempt({ clock: [1, 2, 6, 5, 10, 11, 12, 14, 18, 19, 21] }).data.ms.transfer).toBeNull();
  });
});
