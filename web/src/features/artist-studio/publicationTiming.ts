import type { TransactionFeedbackFact } from '../../shared/types';
import { streamingReference } from '../../shared/utils/protectedAudio';

const milestones = ['prepared', 'audio', 'assets', 'details', 'approval', 'submitted', 'confirmed', 'visible'] as const;
type Milestone = (typeof milestones)[number];
export type PublicationTiming = ReturnType<typeof startPublicationTiming>;

function elapsed(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function buildInfo() {
  const sha = import.meta.env.VITE_DOTIFY_BUILD_SHA;
  const config = import.meta.env.VITE_DOTIFY_BUILD_CONFIG_DIGEST;
  const product = import.meta.env.VITE_DOTIFY_PRODUCT_APP_VERSION;
  if (import.meta.env.VITE_DOTIFY_BUILD_CLEAN !== 'true' || !sha || !config || !/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{64}$/.test(config)) return null;
  if (product && !/^\[\d+,\s*\d+,\s*\d+\]$/.test(product)) return null;
  return { sha, config, product: product || null };
}

// One mounted attempt, including the time spent waiting for the person signing.
// An interrupted or out-of-order measurement must never change publication.
export function startPublicationTiming(fixture: boolean, now = () => performance.now()) {
  const start = Math.round(now());
  const marks: number[] = [start];
  let invalid = !Number.isSafeInteger(start) || start < 0;
  let checks = 0;
  let posts = 0;
  let sent: number | undefined;
  let received: number | undefined;
  let coverPosted = false;
  let layout: 'unixfs-files-v1' | 'rendition-pack-v1' | undefined;
  let cover: 'posted' | 'prepared' | 'none' = 'none';
  let serial = false;

  function mark(stage: Milestone) {
    const instant = Math.round(now());
    if (milestones[marks.length - 1] !== stage || !Number.isSafeInteger(instant) || instant < marks[marks.length - 1]) invalid = true;
    marks.push(instant);
  }

  return {
    mark,
    transfer(stage: 'send' | 'accepted') {
      if (stage === 'send') {
        posts++;
        sent = Math.round(now());
        received = undefined;
      } else {
        received = Math.round(now());
      }
    },
    postingCover() {
      coverPosted = true;
    },
    assets(ref: string, hasCover: boolean, sequential: boolean) {
      layout = streamingReference(ref)?.layout;
      cover = !hasCover ? 'none' : coverPosted ? 'posted' : 'prepared';
      serial = sequential;
      mark('assets');
    },
    checkingCatalog() {
      checks++;
    },
    visible(): { total: TransactionFeedbackFact; details: TransactionFeedbackFact[] } | null {
      mark('visible');
      if (invalid || !layout) return null;
      const [begin, prepared, audio, assets, details, approval, submitted, confirmed, visible] = marks;
      const transfer =
        posts === 1 &&
        sent !== undefined &&
        received !== undefined &&
        Number.isSafeInteger(sent) &&
        Number.isSafeInteger(received) &&
        prepared <= sent &&
        sent <= received &&
        received <= audio
          ? received - sent
          : null;
      const durations = {
        prepare: prepared - begin,
        audio: serial ? audio - prepared : null,
        transfer,
        cover: serial && cover !== 'none' ? assets - audio : null,
        assets: assets - prepared,
        details: details - assets,
        service: approval - details,
        approval: submitted - approval,
        confirmation: confirmed - submitted,
        catalog: visible - confirmed,
        total: visible - begin
      };
      // Build this record by inclusion. No absolute clock, identifiers, title,
      // transaction, media reference, receipt, file size or account goes in it.
      const copyValue = JSON.stringify({
        schema: 'dotify-publication-v1',
        source: fixture ? 'fixture' : 'studio',
        build: buildInfo(),
        layout,
        audio: posts === 0 ? 'prepared' : posts > 1 ? 'retried' : 'posted',
        cover,
        serial,
        checks,
        ms: durations
      });
      const facts: TransactionFeedbackFact[] = [];
      function add(label: string, duration: number | null) {
        if (duration !== null) facts.push({ label, value: duration < 1000 ? `${duration} ms` : elapsed(duration), presentation: 'measurement' });
      }
      add('Initial checks', durations.prepare);
      add(serial ? 'Audio preparation and storage' : 'Music and cover', serial ? durations.audio : durations.assets);
      if (serial) add('Of which audio upload', transfer);
      add('Cover preparation', durations.cover);
      add('Saving details', durations.details);
      add('Service check', durations.service);
      add('Approval and submission', durations.approval);
      add('Confirmation wait', durations.confirmation);
      add('Catalog wait', durations.catalog);
      facts.push({ label: 'Catalog checks', value: String(checks), presentation: 'measurement' });
      facts.push({ label: 'Publication timings', value: elapsed(durations.total), copyValue, copyLabel: 'Copy timings without personal details' });
      return { total: { label: 'Time to publish', value: elapsed(durations.total), presentation: 'measurement' }, details: facts };
    }
  };
}
