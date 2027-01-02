import { createStreamingPlayback, fetchStreamingObject, type StreamingTransportOptions } from '../../src/features/catalog/streamingPlayback';
import { bulletinHostMediaDeps } from '../../src/features/catalog/bulletinHostMedia';
import { prepareHostCompactMedia } from '../../src/features/catalog/bulletinCompactMedia';
import { readStreamingManifest, decryptStreamingMedia } from '../../src/features/catalog/streamingFormat';
import { compatibilityMp4 } from '../../src/features/catalog/compatibilityMp4';
import { configureStreamingAudioElement } from '../../src/features/catalog/streamingMediaSource';
import { registerAudioGain, forgetAudioGain, attachAudioNormalization, normalizedAudioCapture } from '../../src/features/player/audioNormalization';
import { pauseHostAudio, resumeHostAudioOutput, retireHostAudio } from '../../src/features/player/hostAudioOutput';
import { audioOutputObservations } from '../../src/features/player/audioOutputLifecycle';
import type { StreamingScope } from '../../src/features/catalog/streamingFormat';
import { GuestToneMeter, syntheticTone } from './synthetic-audio-signal';

type Layout = 'standard' | 'compact';
type ReaderMetric = Parameters<NonNullable<Parameters<typeof createStreamingPlayback>[0]['onMetric']>>[0];
type Fixture = {
  mode: 'web' | 'host';
  storageComparison?: boolean;
  keyHex?: string;
  scope: StreamingScope;
  blocks: Record<string, string>; // Playback-reachable ciphertext only, no archive.
  graphs: Record<Layout, { root: string; ref: string }>;
};
const fixture: Fixture = Reflect.get(window, '__codecFixture');
const decode = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
let audio = document.querySelector('audio')!;
const nativeCalls: string[] = [];
const metrics: ReaderMetric[] = [];
const errors: string[] = [];
bulletinHostMediaDeps.insideHost = () => fixture.mode === 'host';
bulletinHostMediaDeps.queryBytes = async cid => {
  nativeCalls.push(cid);
  if (fixture.storageComparison) {
    const response = await fetch('http://127.0.0.1:5294/test-host/' + encodeURIComponent(cid), { cache: 'no-store' });
    if (!response.ok) throw Error('Local test provider unavailable');
    return { ok: true, value: new Uint8Array(await response.arrayBuffer()) };
  }
  if (!fixture.blocks[cid]) throw new Error('Synthetic playback dependency missing');
  return { ok: true, value: decode(fixture.blocks[cid]) };
};
let owner: AbortController | undefined;
let url: string | undefined;
let progressive = false;
let startedAt = 0;
let firstSignalMs: number | null = null;
let lastSignal = syntheticTone(new Float32Array(), 48_000);
let probe: AudioContext | undefined;
let probeSource: MediaStreamAudioSourceNode | undefined;
let sourceMeter: AnalyserNode | undefined;
let sourceGain: GainNode | undefined;
let analyser: AnalyserNode | undefined;
let samples: Float32Array | undefined;
const peers: RTCPeerConnection[] = [];
let guestContext: AudioContext | undefined;
let guestAnalyser: AnalyserNode | undefined;
let guestAudio: HTMLAudioElement | undefined;
let guestMeter = new GuestToneMeter();

// Observe the actual normalized leg in this synthetic page only. A healthy
// source is useful for diagnosing silence, but cannot satisfy the output gate.
function attachMeasuredOutput(element: HTMLAudioElement) {
  const connect = AudioNode.prototype.connect;
  const observe = (node: GainNode) => {
    sourceGain = node;
    sourceMeter = node.context.createAnalyser();
    // Give the diagnostic branch a rendering path without a second audible
    // output. The normalization context owns and closes these nodes.
    const silent = node.context.createGain();
    silent.gain.value = 0;
    Reflect.apply(connect, node, [sourceMeter]);
    sourceMeter.connect(silent).connect(node.context.destination);
  };
  AudioNode.prototype.connect = function (this: AudioNode, ...args: [AudioNode | AudioParam, ...number[]]) {
    if (this instanceof GainNode && args[0] instanceof MediaStreamAudioDestinationNode) observe(this);
    return Reflect.apply(connect, this, args);
  } as AudioNode['connect'];
  try {
    attachAudioNormalization(element);
  } finally {
    AudioNode.prototype.connect = connect;
  }
}

async function releaseMeasuredOutput(element: HTMLAudioElement) {
  const context = sourceGain?.context as AudioContext | undefined;
  const tracks = normalizedAudioCapture(element)?.stream.getAudioTracks();
  sourceMeter = undefined;
  sourceGain = undefined;
  if (!context) {
    retireHostAudio(element);
    if (tracks) throw new Error('Missing context for the previous capture');
    return;
  }
  // Production retires a graph synchronously. Wait for the browser to
  // relinquish its context before measuring the next selection.
  const close = context.close;
  let closed: Promise<void> | undefined;
  context.close = () => (closed = close.call(context));
  try {
    retireHostAudio(element);
  } finally {
    Reflect.deleteProperty(context, 'close');
  }
  await closed;
  if (!closed || context.state !== 'closed') throw new Error('Previous normalization context did not close');
  if (tracks?.length !== 1 || tracks[0].readyState !== 'ended' || normalizedAudioCapture(element))
    throw new Error('Expected the previous capture to be removed and its single track to end');
}

function sourceEvidence() {
  if (!sourceMeter || !sourceGain) return null;
  const input = new Float32Array(sourceMeter.fftSize);
  sourceMeter.getFloatTimeDomainData(input);
  return {
    state: sourceMeter.context.state,
    seconds: sourceMeter.context.currentTime,
    gain: sourceGain.gain.value,
    tone: syntheticTone(input, sourceMeter.context.sampleRate),
    tracks: normalizedAudioCapture(audio)
      ?.stream.getAudioTracks()
      .map(track => ({ enabled: track.enabled, muted: track.muted, state: track.readyState }))
  };
}

async function stop() {
  if (!owner || owner.signal.aborted) return;
  owner.abort();
  const released = releaseMeasuredOutput(audio);
  probeSource?.disconnect();
  probeSource = undefined;
  const probeClosed = probe?.close();
  probe = undefined;
  analyser = undefined;
  samples = undefined;
  if (url) {
    forgetAudioGain(url);
    URL.revokeObjectURL(url);
  }
  url = undefined;
  await Promise.all([released, probeClosed]);
}
function decodeTestKey(hex: string) {
  if (!/^[a-f0-9]{64}$/.test(hex)) throw Error('Invalid synthetic key');
  return Uint8Array.from(hex.match(/../g)!, value => parseInt(value, 16));
}

async function anonymousKey(layout: Layout) {
  const { runtimeAddress, contentHash, keyVersion } = fixture.scope;
  const { RELEASE_BOUND_CONTENT_KEY_VERSION, requestFreeContentKey } = await import('../../src/services/keyService');
  if (layout !== 'standard' || keyVersion !== RELEASE_BOUND_CONTENT_KEY_VERSION || Object.keys(fixture.blocks).length) {
    throw Error('Expected a cold standard recording');
  }
  const result = await requestFreeContentKey(contentHash as `0x${string}`, {
    releaseId: runtimeAddress + ':' + contentHash,
    runtimeAddress: runtimeAddress as `0x${string}`,
    artistAddress: `0x${'34'.repeat(20)}`,
    audioRef: fixture.graphs.standard.ref,
    keyVersion
  });
  if (result.access !== 'allowed' || result.playbackMode !== 'full' || result.runtime !== runtimeAddress || !result.contentKey.startsWith('0x')) {
    throw Error('No matching Free key');
  }
  return decodeTestKey(result.contentKey.slice(2));
}

async function start(layout: Layout, compatibility = false, ahead = 4) {
  // Keep the untouched page element on first load. PersistentAudio mounts
  // a fresh element for each subsequent resolved source.
  if (owner) {
    await stop();
    const next = new Audio();
    next.id = audio.id;
    audio.replaceWith(next);
    audio = next;
  }
  const element = audio;
  const selection = new AbortController();
  owner = selection;
  metrics.length = 0;
  errors.length = 0;
  firstSignalMs = null;
  firstPlay = { frames: 0 };
  lastSignal = syntheticTone(new Float32Array(), 48_000);
  startedAt = performance.now();
  const graph = fixture.graphs[layout];
  if (compatibility) {
    Object.defineProperty(window, 'MediaSource', { configurable: true, value: undefined });
    Object.defineProperty(window, 'ManagedMediaSource', { configurable: true, value: undefined });
  }
  const prepared = await createStreamingPlayback({
    cid: graph.root,
    audioRef: graph.ref,
    scope: fixture.scope,
    key: fixture.keyHex === undefined ? await anonymousKey(layout) : decodeTestKey(fixture.keyHex),
    signal: selection.signal,
    audio: () => element,
    forRoomCapture: compatibility,
    bufferAheadSeconds: () => ahead,
    onError: error => errors.push(String(error)),
    onMetric: metric => metrics.push(metric)
    // No custom fetchObject: exercise ordinary Web/native dispatch.
  });
  if (selection.signal.aborted) {
    URL.revokeObjectURL(prepared.url);
    selection.signal.throwIfAborted();
  }
  url = prepared.url;
  progressive = prepared.progressive;
  // Match PersistentAudio's cold (non-adopted) element lifecycle.
  element.crossOrigin = 'anonymous';
  element.preload = 'auto';
  element.setAttribute('playsinline', '');
  configureStreamingAudioElement(element, url);
  registerAudioGain(url, prepared.gainDb);
  element.src = url;
  attachMeasuredOutput(element);
  element.load();
  if (!probe) {
    const capture = normalizedAudioCapture(element);
    if (!capture) throw new Error('Real normalized capture unavailable');
    probe = new AudioContext();
    analyser = probe.createAnalyser();
    const silent = probe.createGain();
    silent.gain.value = 0;
    probeSource = probe.createMediaStreamSource(capture.stream);
    probeSource.connect(analyser).connect(silent).connect(probe.destination);
    samples = new Float32Array(analyser.fftSize);
  }
  return { progressive };
}
function power(meter = analyser) {
  if (!meter || !samples) return 0;
  meter.getFloatTimeDomainData(samples);
  return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
}
function signalEvidence() {
  if (analyser && samples && probe) {
    analyser.getFloatTimeDomainData(samples);
    lastSignal = syntheticTone(samples, probe.sampleRate);
    if (probe.state === 'running' && lastSignal.detected && firstSignalMs === null) firstSignalMs = performance.now() - startedAt;
  } else lastSignal = syntheticTone(new Float32Array(), 48_000);
  return lastSignal;
}
function sampleCapture() {
  return {
    output: signalEvidence(),
    source: sourceEvidence(),
    mediaSeconds: audio.currentTime,
    probeState: probe?.state,
    probeSeconds: probe?.currentTime
  };
}

type Capture = ReturnType<typeof sampleCapture>;
type FirstPlay = { frames: number; first?: Capture; sourceTone?: Capture; last?: Capture };
let firstPlay: FirstPlay = { frames: 0 };
// Sample both sides in the same animation frame. Keep bounded evidence
// even if the source ends or the probe is suspended before the timeout.
function pollFirstTone() {
  const frame = sampleCapture();
  firstPlay.frames++;
  firstPlay.first ??= frame;
  if (frame.source?.tone.detected) firstPlay.sourceTone ??= frame;
  firstPlay.last = frame;
  return frame.probeState === 'running' && frame.output.detected;
}
async function connectGuest(iceServers: RTCIceServer[]) {
  const capture = normalizedAudioCapture(audio);
  if (!capture) throw new Error('Room capture unavailable');
  const sender = new RTCPeerConnection({ iceServers });
  const receiver = new RTCPeerConnection({ iceServers });
  peers.push(sender, receiver);
  // Fix the receiver analysis rate for the storage comparison across
  // runners. The production sender and its default output are unchanged.
  guestContext = new AudioContext(fixture.storageComparison ? { sampleRate: 48_000 } : undefined);
  guestMeter = new GuestToneMeter();
  guestAnalyser = guestContext.createAnalyser();
  const silent = guestContext.createGain();
  silent.gain.value = 0;
  guestAnalyser.connect(silent).connect(guestContext.destination);
  guestAudio = document.createElement('audio');
  // Start real receiver playout as the Room's PersistentAudio does. The meter
  // reads the received stream; muting this duplicate avoids two local outputs.
  guestAudio.muted = true;
  document.body.append(guestAudio);
  receiver.ontrack = event => {
    guestAudio!.srcObject = event.streams[0];
    guestContext!.createMediaStreamSource(event.streams[0]).connect(guestAnalyser!);
  };
  capture.stream.getAudioTracks().forEach(track => sender.addTrack(track, capture.stream));
  const gathered = (peer: RTCPeerConnection) =>
    new Promise<void>(resolve => {
      if (peer.iceGatheringState === 'complete') return resolve();
      peer.addEventListener('icegatheringstatechange', () => {
        if (peer.iceGatheringState === 'complete') resolve();
      });
    });
  await sender.setLocalDescription(await sender.createOffer());
  await gathered(sender);
  await receiver.setRemoteDescription(sender.localDescription!);
  await receiver.setLocalDescription(await receiver.createAnswer());
  await gathered(receiver);
  await sender.setRemoteDescription(receiver.localDescription!);
}
async function decodeQualities() {
  const graph = fixture.graphs.compact;
  const signal = new AbortController().signal;
  if (!fixture.keyHex) throw Error('Missing fixture key');
  const key = decodeTestKey(fixture.keyHex);
  const transport: StreamingTransportOptions = { layout: 'rendition-pack-v1' };
  const read = (name: string, max: number) => fetchStreamingObject(graph.root, name, max, signal, undefined, true, transport);
  const manifest = await read('manifest.json', 256 * 1024);
  const context = await readStreamingManifest(manifest, key, fixture.scope);
  if (fixture.mode === 'host')
    transport.compactRead = (await prepareHostCompactMedia({ root: graph.root, manifestBytes: manifest, key, scope: fixture.scope, signal })).read;
  const decoder = new AudioContext();
  const result: Array<{ bitrate: number; seconds: number; rms: number }> = [];
  try {
    for (const rendition of context.manifest.renditions) {
      const parts: Uint8Array[] = [];
      for (const object of [rendition.init, ...rendition.segments])
        parts.push(await decryptStreamingMedia(context, object, await read(object.path, object.encryptedLength)));
      const complete = await new Blob(compatibilityMp4(parts)).arrayBuffer();
      const decoded = await decoder.decodeAudioData(complete);
      const pcm = decoded.getChannelData(0);
      result.push({ bitrate: rendition.bitrateKbps, seconds: decoded.duration, rms: Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length) });
      parts.forEach(part => part.fill(0));
    }
    return result;
  } finally {
    key.fill(0);
    await decoder.close();
  }
}
document.querySelector<HTMLButtonElement>('#play')!.onclick = () => {
  const selection = owner;
  void Promise.all([resumeHostAudioOutput(audio), probe?.resume(), guestContext?.resume(), audio.play(), guestAudio?.play()]).catch(error => {
    if (selection === owner && !selection?.signal.aborted) errors.push(String(error));
  });
};
export const harness = {
  start,
  stop,
  connectGuest,
  decodeQualities,
  rtcStats: async () =>
    Promise.all(
      peers.map(async peer =>
        [...(await peer.getStats()).values()]
          .filter(row => ['inbound-rtp', 'outbound-rtp', 'media-source'].includes(row.type))
          .map(row => ({ type: row.type, energy: row.totalAudioEnergy, level: row.audioLevel, sent: row.packetsSent, received: row.packetsReceived }))
      )
    ),
  guestSignal: () => {
    if (!guestAnalyser || guestAnalyser.context.state !== 'running') return null;
    const frame = new Float32Array(guestAnalyser.fftSize);
    guestAnalyser.getFloatTimeDomainData(frame);
    const signal = syntheticTone(frame, guestAnalyser.context.sampleRate);
    return { ...signal, audible: signal.rms > 0.01, captureChannels: normalizedAudioCapture(audio)?.channelCount };
  },
  signalEvidence,
  sourceEvidence,
  sampleCapture,
  pollFirstTone,
  firstPlayEvidence: () => firstPlay,
  enableProbeInput: (enabled: boolean) => {
    const track = probeSource?.mediaStream.getAudioTracks()[0];
    if (!track) throw new Error('Missing capture track');
    track.enabled = enabled;
  },
  pause: () => pauseHostAudio(audio),
  guestPower: () => (guestAnalyser ? power(guestAnalyser) : 0),
  guestTone: () => {
    if (!guestAnalyser || guestAnalyser.context.state !== 'running') return false;
    const frame = new Float32Array(guestAnalyser.fftSize);
    guestAnalyser.getFloatTimeDomainData(frame);
    // The strongest FFT bin helps diagnose resampling. Only the time
    // domain measurement at the expected frequency decides the result.
    const bins = new Float32Array(guestAnalyser.frequencyBinCount);
    guestAnalyser.getFloatFrequencyData(bins);
    const peak = bins.indexOf(Math.max(...bins));
    const rate = guestAnalyser.context.sampleRate;
    const peakHz = Number.isFinite(bins[peak]) ? (peak * rate) / guestAnalyser.fftSize : null;
    return guestMeter.check(frame, rate, peakHz);
  },
  guestEvidence: () => guestMeter.summary(),
  seek: (seconds: number) => {
    audio.currentTime = seconds;
  },
  snapshot: () => ({
    nativeCalls,
    metrics,
    errors,
    progressive,
    firstSignalMs,
    signalEvidence: lastSignal,
    currentTime: audio.currentTime,
    paused: audio.paused,
    ended: audio.ended,
    mediaError: audio.error?.message ?? null,
    duration: audio.duration,
    liveCaptureTracks:
      normalizedAudioCapture(audio)
        ?.stream.getAudioTracks()
        .filter(t => t.readyState === 'live').length ?? 0,
    peers: peers.map(peer => ({ connection: peer.connectionState, ice: peer.iceConnectionState })),
    // Distinguish the normalization/source context from this downstream probe.
    // Both clocks can run while one graph emits no measurable samples.
    sourceOutput: audioOutputObservations(),
    normalized: sourceEvidence(),
    probeSeconds: probe?.currentTime ?? null,
    probeState: probe?.state ?? null,
    probeSampleRate: probe?.sampleRate ?? null,
    guestState: guestContext?.state ?? null,
    guestPlaying: guestAudio ? !guestAudio.paused : null
  }),
  dispose: async () => {
    await stop();
    peers.forEach(peer => peer.close());
    guestAudio?.remove();
    await guestContext?.close();
  }
};
Reflect.set(window, '__compactAudio', harness);
