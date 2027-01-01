import { afterEach, expect, it, vi } from 'vitest';
import type { Pilot } from './pilot';
import { reviewDownload } from './editions';
import { buySingle, reserve, reviewSingle } from './month';

vi.mock('./mode', () => ({ pilotEnabled: true }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function setup() {
  let saved: string;
  const setItem = vi.fn((_key: string, value: string) => {
    saved = value;
  });
  vi.stubGlobal('sessionStorage', { getItem: () => saved, setItem });
  const { change, dispatchDownload } = await import('./pilot');
  change(({ book, offers: [offer] }) => {
    reserve(book, 500);
    buySingle(book, offer, reviewSingle(book, offer, offer.releases[1].id));
  });
  const read = () => JSON.parse(saved) as Pilot;
  const {
    book,
    offers: [offer]
  } = read();
  const copy = book.copies![0];
  const quote = reviewDownload(book, offer, copy.id, copy.songs[0].id);
  const launch = (start: () => void) => dispatchDownload(offer, quote, start);
  const used = () => read().book.copies![0].songs[0].used;
  return { launch, read, used, change, setItem };
}

it('reserves the slot before dispatch, restores it on refusal and permits only one successful retry', async () => {
  const { launch, used, setItem } = await setup();
  const start = vi.fn();
  setItem.mockImplementationOnce(() => {
    throw Error('Storage full');
  });
  expect(launch(start)).toBe('storage');
  expect(start).not.toHaveBeenCalled();
  expect(used()).toBe(0);
  let duringClick = 0;
  expect(
    launch(() => {
      duringClick = used();
      throw Error('Browser refused');
    })
  ).toBe('unavailable');
  expect(duringClick).toBe(1);
  expect(used()).toBe(0);
  expect(launch(start)).toBe('started');
  expect(used()).toBe(1);
  expect(() => launch(start)).toThrow();
  expect(start).toHaveBeenCalledOnce();
});

it('never rolls a later change back when the launch handler fails', async () => {
  const { launch, used, change, read } = await setup();
  expect(
    launch(() => {
      change(state => {
        state.offset = 10;
      });
      throw Error('Browser refused');
    })
  ).toBe('uncertain');
  expect(used()).toBe(1);
  expect(read().offset).toBe(10);
});

it('does not overwrite a later session write made by the launch handler', async () => {
  const { launch, used, read, change } = await setup();
  expect(
    launch(() => {
      sessionStorage.setItem('dotify.artist-month.simulation.v2', JSON.stringify({ ...read(), offset: 20 }));
      throw Error('Browser refused');
    })
  ).toBe('uncertain');
  expect(used()).toBe(1);
  expect(read().offset).toBe(20);
  expect(() => change(s => s.following.push('test'))).toThrow(/Reload/);
  expect(read().offset).toBe(20);
  const start = vi.fn();
  expect(launch(start)).toBe('uncertain');
  expect(start).not.toHaveBeenCalled();
});

it('refuses a stale dispatch after another write transfers the copy during the read', async () => {
  const { launch, used, read, change } = await setup();
  const outgoing = read();
  outgoing.book.copies![0].holder = 'Ari';
  outgoing.book.copies![0].transfers++;
  sessionStorage.setItem('dotify.artist-month.simulation.v2', JSON.stringify(outgoing));
  const start = vi.fn();
  expect(launch(start)).toBe('uncertain');
  expect(start).not.toHaveBeenCalled();
  expect(() => change(s => s.following.push('test'))).toThrow(/Reload/);
  expect(used()).toBe(0);
  expect(read().book.copies![0].holder).toBe('Ari');
});

it('persists acceptance, both receipts and the new access label together, even after a failed storage write', async () => {
  const { change, read, setItem, launch } = await setup();
  const { demoTracks, pilotAccessLabel, switchListener } = await import('./pilot');
  const { acceptTransfer, offerTransfer, reviewIncoming, reviewOutgoing } = await import('./transfers');
  const copy = read().book.copies![0];
  const track = demoTracks(read()).find(t => t.hash === copy.songs[0].id)!;
  expect(pilotAccessLabel(track, true)).toBe('Purchased');
  change(state => offerTransfer(state, reviewOutgoing(state, copy.id), 'Ari'));
  change(state => switchListener(state, 'Ari'));
  const before = read();
  const review = reviewIncoming(before, copy.id, before.book.copies![0].pending!.id);
  const accept = () => change(state => acceptTransfer(state, review));
  setItem.mockImplementationOnce(() => {
    throw Error('Storage full');
  });
  expect(accept).toThrow(/Storage full/);
  expect(read()).toEqual(before);
  expect(pilotAccessLabel(track, false)).toBe('Month or single');
  accept();
  expect(read().book.copies![0]).toMatchObject({ holder: 'Ari', transfers: 1 });
  expect(read().book.transferReceipts).toHaveLength(1);
  expect(read().otherBooks?.[copy.holder].transferReceipts).toEqual(read().book.transferReceipts);
  expect(pilotAccessLabel(track, true)).toBe('Received');
  const start = vi.fn();
  expect(() => launch(start)).toThrow();
  expect(start).not.toHaveBeenCalled();
  expect(() => accept()).toThrow();
});

it.each(['thrown', 'ignored'])('keeps the reservation if a rollback write is %s', async refusal => {
  const { launch, used, setItem } = await setup();
  expect(
    launch(() => {
      setItem.mockImplementationOnce(() => {
        if (refusal === 'thrown') throw Error('Storage full');
      });
      throw Error('Browser refused');
    })
  ).toBe('uncertain');
  expect(used()).toBe(1);
  expect(launch(vi.fn())).toBe('uncertain');
});
