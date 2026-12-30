import { describe, expect, it } from 'vitest';
import { canRehearsePersonhood, listeningOfferIssue } from './listeningOffer';

describe('listening offers', () => {
  it('permits a rehearsal only on local development against the local chain', () => {
    expect(canRehearsePersonhood(31337, 'http://127.0.0.1:8545')).toBe(true);
    expect(canRehearsePersonhood(31337, 'https://localhost.example.com')).toBe(false);
    expect(canRehearsePersonhood(null, 'http://localhost:8545')).toBe(false);
    expect(canRehearsePersonhood(420420417, 'http://localhost:8545')).toBe(false);
    expect(canRehearsePersonhood(420420417, 'https://eth-rpc-testnet.polkadot.io')).toBe(false);
    expect(canRehearsePersonhood(31337, 'broken')).toBe(false);
  });

  it('requires an explicit choice and does not infer a listener policy from a connected account', () => {
    expect(listeningOfferIssue(null, false)).toBeTruthy();
    expect(listeningOfferIssue(null, true)).toBeTruthy();
    expect(listeningOfferIssue('classic', false)).toBeNull();
    expect(listeningOfferIssue('free', false)).toBeNull();
    expect(listeningOfferIssue('subscription', true)).toBeTruthy();
    expect(listeningOfferIssue('human-free', false)).toBeTruthy();
    expect(listeningOfferIssue('human-free', true)).toBeNull();
  });
});
