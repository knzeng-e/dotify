// One isolated Product account. A real SDK signer and TrUAPI codecs talk to
// this in-process peer. No real Host, permission, signing key or URL here.
import assert from 'node:assert/strict';
import { HostProvider, SignerManager } from '@parity/product-sdk/wallet';
import { createHostTxCreator, getAccountsProvider, getTruApi } from '@parity/product-sdk-host';
import { createFakeHost } from '@parity/product-sdk-host/testing';
import {
  createClient,
  createTransport,
  decodeWireMessage,
  encodeWireMessage,
  scale,
  MESSAGE_TYPE_REQUEST,
  MESSAGE_TYPE_RESPONSE,
  VersionedHostCreateTransactionRequest as requestCodec,
  VersionedHostCreateTransactionResponse as responseCodec,
  VersionedHostCreateTransactionError as errorCodec
} from '@parity/truapi';
import { SIGNING_CREATE_TRANSACTION as signing } from '@parity/truapi/wire-table';

const product = 'dotify-test01.dot';
const response = scale.Result(responseCodec, scale.CallError(errorCodec));

async function exchange(frame, reply, dimensions) {
  const request = decodeWireMessage(frame);
  assert.ok(request.isOk());
  const { requestId, payload } = request.value;
  assert.equal(payload.traitId, signing.trait);
  assert.equal(payload.methodId, signing.method);
  assert.equal(payload.messageType, MESSAGE_TYPE_REQUEST);
  dimensions.requestFrame = frame.length;
  dimensions.requestPayload = payload.value.length;
  const decoded = requestCodec.dec(payload.value);
  assert.equal(decoded.tag, 'V2');
  assert.deepEqual(decoded.value.signer, { dotNsIdentifier: product, derivationIndex: { tag: 'Index', value: 0 } });
  assert.deepEqual(decoded.value.contacts, []);
  const result = await reply(decoded.value);
  const bytes =
    typeof result === 'string'
      ? response.enc({ success: true, value: { tag: 'V2', value: { transaction: result } } })
      : response.enc({ success: false, value: { tag: 'Domain', value: { tag: 'V2', value: result } } });
  const sent = encodeWireMessage({ requestId, payload: { ...payload, messageType: MESSAGE_TYPE_RESPONSE, value: bytes } });
  assert.ok(sent.isOk());
  dimensions.responsePayload = bytes.length;
  dimensions.responseFrame = sent.value.length;
  return sent.value;
}

// createFakeHost changes a process-wide override. Run each case serially and
// ensure the real provider is unreachable, even on an assertion failure.
export async function withProductSigner(publicKey, reply, run, dimensions = {}) {
  const fake = createFakeHost({ publicKey });
  let manager, transport, receive, failure;
  let calls = 0;
  try {
    assert.ok((await getTruApi()) === fake.client);
    transport = createTransport({
      subscribe(fn) {
        receive = fn;
        return () => {
          receive = undefined;
        };
      },
      postMessage(frame) {
        assert.equal(++calls, 1);
        void exchange(frame, reply, dimensions)
          .then(bytes => receive(bytes))
          .catch(error => {
            failure = error;
            transport.dispose();
          });
      }
    });
    const peer = createClient(transport);
    fake.client.signing.createTransaction = request => peer.signing.createTransaction(request);
    const accounts = await getAccountsProvider();
    assert.ok(accounts && (await getTruApi()) === fake.client);
    manager = new SignerManager({
      dappName: product,
      persistence: null,
      createProvider(kind) {
        assert.equal(kind, 'host');
        return new HostProvider({
          productAccount: { dotNsIdentifier: product, derivationIndex: 0, requestName: false },
          loadAccountsProvider: async () => accounts,
          requestChainSubmitPermission: false,
          maxRetries: 1
        });
      }
    });
    const connection = await manager.connect('host');
    assert.ok(connection.ok && connection.value.length === 1);
    assert.deepEqual(manager.getSigner()?.publicKey, publicKey);
    const result = await run(() => manager.getSigner());
    if (failure) throw failure;
    assert.equal(calls, 1);
    return result;
  } finally {
    try {
      manager?.destroy();
    } finally {
      try {
        transport?.dispose();
      } finally {
        fake.dispose();
      }
    }
  }
}

// A controllable creator for stalled, malformed or changed responses. It
// never reaches either the installed account provider or the network.
export function testSigner(publicKey, sendToHost) {
  return createHostTxCreator(publicKey, sendToHost, async () => {
    throw new Error('Raw signing is unavailable in this fixture');
  });
}
