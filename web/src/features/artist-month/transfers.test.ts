import { describe, expect, it } from 'vitest';
import {
  authorizeDownload,
  benefitReview,
  buyAlbum,
  compose,
  extend,
  publishAlbum,
  redeemBenefit,
  reviewAlbum,
  reviewDownload,
  reviewExtension
} from './editions';
import { access, copyOrigin, publish, reserve } from './month';
import { initialPilot, switchListener } from './pilot';
import { acceptTransfer, cancelTransfer, declineTransfer, offerTransfer, pendingTransfer, reviewIncoming, reviewOutgoing } from './transfers';

function setup() {
  const state = initialPilot();
  const offer = state.offers[0];
  const [outside, included, , proof] = offer.releases;
  const from = state.book.payer;
  reserve(state.book, 500);
  state.book.level = 2;
  offer.extensionPrice = 25;
  offer.holderUse = 'event';
  offer.holderEvent = 1;
  offer.holderOffer = 'Concert';
  const tracks = [included.id, proof.id];
  const album = compose(offer, 'Lumière', [...tracks, outside.id], 100, tracks);
  publishAlbum(offer, album);
  const copy = buyAlbum(state.book, offer, reviewAlbum(state.book, offer, album.id));
  const send = (to = 'Ari') => offerTransfer(state, reviewOutgoing(state, copy.id), to);
  const open = (id: string) => reviewIncoming(state, copy.id, id);
  const save = () => authorizeDownload(state.book, offer, reviewDownload(state.book, offer, copy.id, included.id));
  const enter = () => redeemBenefit(state.book, offer, benefitReview(state.book, offer, copy.id)!);
  return { state, offer, included, proof, outside, copy, from, send, open, save, enter };
}

describe('Private offers in the artist-month rehearsal', () => {
  it('keeps rights with the sender until the named listener accepts, with a receipt separate from purchases', () => {
    const { state, offer, included, proof, outside, copy, from, send, open, save } = setup();
    expect(copyOrigin(state.book, offer, included)).toBe('Purchased');
    save();
    const id = send();
    expect(() => open(id)).toThrow();
    expect(() => send('Lou')).toThrow();
    expect(access(state.book, offer, included.id, 0)).toBe(true);
    expect(benefitReview(state.book, offer, copy.id)?.used).toBe(false);
    switchListener(state, 'Ari');
    expect(access(state.book, offer, included.id, 0)).toBe(false);
    expect(() => save()).toThrow();
    expect(benefitReview(state.book, offer, copy.id)).toBeUndefined();
    expect(() => cancelTransfer(state, copy.id, id)).toThrow();
    const review = open(id);
    expect(review).toMatchObject({
      from,
      to: 'Ari',
      version: 0,
      name: 'Naya',
      title: 'Lumière',
      copyId: copy.id,
      changed: false,
      tracks: [
        { id: included.id, left: 3, proof: 0, active: true },
        { id: proof.id, left: 4, proof: 1, active: true }
      ],
      excluded: [{ id: outside.id, mode: 'free' }],
      benefit: { used: false },
      recharge: { price: 25, recipient: 'Naya Studio' }
    });
    expect(review).not.toHaveProperty('amount');
    expect(review).not.toHaveProperty('buyer');
    switchListener(state, 'Lou');
    expect(() => open(id)).toThrow();
    expect(() => declineTransfer(state, review)).toThrow();
    expect(() => acceptTransfer(state, review)).toThrow();
    expect(() => cancelTransfer(state, copy.id, id)).toThrow();
    switchListener(state, 'Ari');
    expect(() => acceptTransfer(state, { ...review, to: 'Lou' })).toThrow();
    expect(() => acceptTransfer(state, { ...review, tracks: [] })).toThrow();
    expect(copy.holder).toBe(from);
    acceptTransfer(state, review);
    expect(() => acceptTransfer(state, review)).toThrow();
    expect(copy.holder).toBe('Ari');
    expect(copy.transfers).toBe(1);
    expect(copy.pending).toBeUndefined();
    expect(copyOrigin(state.book, offer, included)).toBe('Received');
    expect(access(state.book, offer, included.id, 0)).toBe(true);
    expect(access(state.book, offer, proof.id, 0)).toBe(false);
    const receipt = { id, copyId: copy.id, from, to: 'Ari', version: 1, artist: 'Naya', title: 'Lumière' };
    expect(state.book.transferReceipts).toEqual([receipt]);
    expect(state.book).toMatchObject({ purchases: [], orders: [], level: 0, main: 500, credit: 0 });
    switchListener(state, from);
    expect(state.book.transferReceipts).toEqual([receipt]);
    expect(state.book).toMatchObject({ level: 2, credit: 400 });
    expect(access(state.book, offer, included.id, 0)).toBe(false);
    expect(copyOrigin(state.book, offer, included)).toBeUndefined();
    switchListener(state, 'Lou');
    expect(state.book.transferReceipts).toBeUndefined();
  });

  it('supports refusal and cancellation without moving anything and rejects an old review on identical re-offer', () => {
    const { state, copy, from, send, open } = setup();
    for (const to of ['Nobody', '', from, ' Ari']) expect(() => send(to)).toThrow();
    const before = structuredClone(copy);
    const first = send();
    switchListener(state, 'Ari');
    const declined = open(first);
    declineTransfer(state, declined);
    expect(copy).toEqual(before);
    expect(() => acceptTransfer(state, declined)).toThrow();
    switchListener(state, from);
    const second = send();
    switchListener(state, 'Ari');
    const canceled = open(second);
    switchListener(state, from);
    cancelTransfer(state, copy.id, second);
    expect(copy).toEqual(before);
    const third = send();
    expect(() => cancelTransfer(state, copy.id, second)).toThrow();
    switchListener(state, 'Ari');
    for (const old of [declined, canceled]) {
      expect(() => acceptTransfer(state, old)).toThrow();
      expect(() => declineTransfer(state, old)).toThrow();
    }
    expect(state.book.transferReceipts).toBeUndefined();
    acceptTransfer(state, open(third));
    expect(copy.transfers).toBe(1);
  });

  it.each(['download', 'recharge', 'recharge then spend', 'admission', 'availability', 'proof', 'price'])(
    'requires fresh review after a change to %s',
    operation => {
      const { state, copy, included, offer, from, send, open, save, enter } = setup();
      if (operation.startsWith('recharge')) for (let i = 0; i < 4; i++) save();
      const id = send();
      switchListener(state, 'Ari');
      const old = open(id);
      switchListener(state, from);
      if (operation === 'download') save();
      if (operation.startsWith('recharge')) {
        extend(state.book, offer, reviewExtension(state.book, offer, copy.id, included.id));
        if (operation === 'recharge then spend') for (let i = 0; i < 4; i++) save();
      }
      if (operation === 'admission') enter();
      if (operation === 'availability') included.active = false;
      if (operation === 'proof') publish(state.book, offer, { ...included, mode: 'human-free', level: 2 }, 1);
      if (operation === 'price') offer.extensionPrice = 30;
      switchListener(state, 'Ari');
      expect(() => acceptTransfer(state, old)).toThrow(/Review/);
      expect(copy.holder).toBe(from);
      expect(state.book.transferReceipts).toBeUndefined();
      const refreshed = open(id);
      expect(refreshed.changed).toBe(true);
      if (operation === 'download') expect(refreshed.tracks[0].left).toBe(3);
      if (operation === 'recharge') expect(refreshed.tracks[0].left).toBe(4);
      if (operation === 'recharge then spend') expect(refreshed.tracks[0].left).toBe(0);
      if (operation === 'admission') expect(refreshed.benefit?.used).toBe(true);
      if (operation === 'availability') expect(refreshed.tracks[0].active).toBe(false);
      if (operation === 'proof') expect(refreshed.tracks[0].proof).toBe(2);
      if (operation === 'price') expect(refreshed.recharge?.price).toBe(30);
      acceptTransfer(state, refreshed);
      expect(state.book.credit).toBe(0);
      expect(state.book.extensions).toBeUndefined();
      expect(benefitReview(state.book, offer, copy.id)?.used).toBe(operation === 'admission');
    }
  );

  it('expires the offer if ownership changes, even when the same holder returns', () => {
    const { state, copy, send, open } = setup();
    const id = send();
    switchListener(state, 'Ari');
    const old = open(id);
    copy.transfers += 2;
    expect(pendingTransfer(copy)).toBeUndefined();
    expect(() => open(id)).toThrow();
    expect(() => acceptTransfer(state, old)).toThrow();
    expect(state.book.transferReceipts).toBeUndefined();
  });
});
