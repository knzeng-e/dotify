/** Offline #406 research. Never imports a Host client, signer or chain transport. */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const hash = value => createHash('sha256').update(value).digest('hex');

export function inspectPaymentDeclarations(hostText, protocolText) {
  const parse = text => ts.createSourceFile('surface.d.ts', text, ts.ScriptTarget.Latest, true);
  const host = parse(hostText);
  const protocol = parse(protocolText);
  const named = (source, name) =>
    source.statements.find(node => node.name?.text === name && (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)));
  const members = node => (node && ts.isInterfaceDeclaration(node) ? node.members.map(member => member.name?.getText()) : []);
  const tags = name => {
    const node = named(protocol, name);
    if (!node || !ts.isTypeAliasDeclaration(node)) return [];
    const found = [];
    function visit(child) {
      if (
        ts.isPropertySignature(child) &&
        child.name.getText() === 'tag' &&
        child.type &&
        ts.isLiteralTypeNode(child.type) &&
        ts.isStringLiteral(child.type.literal)
      )
        found.push(child.type.literal.text);
      ts.forEachChild(child, visit);
    }
    visit(node);
    return found.sort();
  };
  const manager = named(host, 'PaymentManager');
  const member = manager && ts.isInterfaceDeclaration(manager) ? manager.members.find(member => member.name?.getText() === 'requestPayment') : undefined;
  const request = member && ts.isMethodSignature(member) ? member : undefined;
  const protocolRequest = named(protocol, 'HostPaymentRequest');
  const requestFields = members(protocolRequest);
  const hasRequiredId = node =>
    Boolean(
      node &&
      ts.isInterfaceDeclaration(node) &&
      node.members.some(member => member.name?.getText() === 'id' && !member.questionToken && member.type?.getText() === 'HexString')
    );
  const protocolCallerChosenId = hasRequiredId(protocolRequest);
  // 0.29 accepts an optional fourth id; 0.33 takes a request object. Either can
  // carry Dotify's pre-persisted id. Optionality is an adapter obligation, not
  // evidence that the SDK cannot forward a caller id. No Host support is inferred.
  const parameterTypes = request?.parameters.map(parameter => parameter.type?.getText() ?? 'unknown') ?? [];
  const paymentRequest = named(host, 'PaymentRequest');
  const objectId =
    parameterTypes.length === 1 &&
    parameterTypes[0] === 'PaymentRequest' &&
    paymentRequest &&
    ts.isInterfaceDeclaration(paymentRequest) &&
    paymentRequest.members.find(member => member.name?.getText() === 'id' && member.type?.getText() === 'HexString');
  const positionalId =
    JSON.stringify(parameterTypes) === JSON.stringify(['bigint', 'HexString', 'number', 'HexString']) && request.parameters[3].name.getText() === 'id'
      ? request.parameters[3]
      : null;
  const sdkId = objectId || positionalId;
  const sdkCallerChosenId = Boolean(sdkId);
  const sdkCallerIdRequired = Boolean(sdkId && !sdkId.questionToken && !sdkId.initializer);
  const sdkCallerIdForm = sdkId ? (objectId ? 'request-object' : 'fourth-argument') : 'unavailable';
  return {
    requestParameterTypes: parameterTypes,
    callerChosenId: protocolCallerChosenId && sdkCallerChosenId,
    protocolCallerChosenId,
    sdkCallerChosenId,
    sdkCallerIdRequired,
    sdkCallerIdForm,
    requestFields,
    statusTags: tags('HostPaymentStatusSubscribeItem'),
    requestErrorTags: tags('HostPaymentError'),
    statusLookupFields: members(named(protocol, 'HostPaymentStatusSubscribeRequest')),
    hostDeclarationsSha256: hash(hostText),
    protocolDeclarationsSha256: hash(protocolText)
  };
}

export async function inspectPinnedPayments(root = web) {
  const packages = join(root, 'node_modules', '@parity');
  const [sdk, host, protocol, hostText, protocolText] = await Promise.all([
    readFile(join(root, 'package.json'), 'utf8').then(JSON.parse),
    readFile(join(packages, 'product-sdk-host/package.json'), 'utf8').then(JSON.parse),
    readFile(join(packages, 'truapi/package.json'), 'utf8').then(JSON.parse),
    readFile(join(packages, 'product-sdk-host/dist/index.d.ts'), 'utf8'),
    readFile(join(packages, 'truapi/dist/generated/types.d.ts'), 'utf8')
  ]);
  if (sdk.dependencies['@parity/product-sdk-host'] !== host.version) throw new Error('Installed Host SDK differs from the tracked pin.');
  return {
    sdk: sdk.dependencies['@parity/product-sdk'],
    host: host.version,
    protocol: protocol.version,
    ...inspectPaymentDeclarations(hostText, protocolText)
  };
}

const u32 = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const hash32 = value => typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value);
const fields = (item, names) =>
  item !== null &&
  typeof item === 'object' &&
  !Array.isArray(item) &&
  Object.keys(item).length === names.length &&
  names.every(name => Object.hasOwn(item, name));
const failures = new Set([
  'BalanceLow',
  'Denied',
  'BadCoins',
  'SnipedCoins',
  'PurseNotFound',
  'ReceivableNotFound',
  'UnsupportedChannel',
  'UserAgentCapabilityUnavailable',
  'Internal'
]);

// Local evidence policy on decoded V1 values. The codec permits an empty
// vector. A positive observation without any coin references cannot be checked.
function referenceShape(ref, positive) {
  if (!fields(ref, ['root', 'leaves']) || !hash32(ref.root) || !Array.isArray(ref.leaves) || (positive && !ref.leaves.length)) return false;
  const coins = new Set();
  for (const pair of ref.leaves) {
    if (!Array.isArray(pair) || pair.length !== 2 || !hash32(pair[0]) || !hash32(pair[1])) return false;
    const coin = pair[0].toLowerCase();
    if (coins.has(coin)) return false;
    coins.add(coin);
  }
  return true;
}

function coinStatus(event, requested) {
  const invalid = 'invalid-observation';
  if (!fields(event, ['tag', 'value']) || requested > 0xffffffffn) return invalid;
  const { tag, value } = event;
  if (!u32(value?.cleared) || BigInt(value.cleared) > requested) return invalid;
  if (tag === 'Clearing') return fields(value, ['clearing', 'cleared']) && u32(value.clearing) ? 'pending' : invalid;
  if (!referenceShape(value.reference, value.cleared > 0)) return invalid;
  if (tag === 'Failed' && fields(value, ['error', 'cleared', 'reference']) && failures.has(value.error)) return value.cleared > 0 ? 'partial' : 'unresolved';
  if (tag === 'Done' && fields(value, ['cleared', 'reference']) && BigInt(value.cleared) === requested) return 'clearing-reported-complete';
  return invalid;
}

/** Every observation is research input, never an entitlement or a verified royalty receipt. */
export function interpretCashObservation(surface, event, requested) {
  if (typeof requested !== 'bigint' || requested <= 0n) throw new Error('Positive exact integer amount required.');
  const result = state => ({ state, allowNewPayment: false, grantsAccess: false, verifiesWorkTip: false });
  if (surface === 'payment') {
    if (event?.tag === 'Processing') return result('pending');
    if (event?.tag === 'Completed') return result('host-reported-complete');
    if (event?.tag === 'ClaimedPartially') {
      const amount = event.value?.actualClaimed;
      return result(typeof amount === 'bigint' && amount >= 0n && amount < requested ? 'partial' : 'invalid-observation');
    }
    // Neither Failed(reason) nor PaymentNotFound proves that no value moved.
    return result('unresolved');
  }
  if (surface === 'coinPayment') return result(coinStatus(event, requested));
  // Both deposit and refund streams deliver this same versioned item. Do
  // not assign a direction, merchant, listener or purchase from either one.
  if (surface === 'coinPaymentItem')
    return result(fields(event, ['tag', 'value']) && event.tag === 'V1' ? coinStatus(event.value, requested) : 'invalid-observation');
  return result('unresolved');
}

/** No executable adapter is returned. These are independent activation requirements. */
export function decideCashWorkTip(surface) {
  const blockers = [];
  if (!surface.callerChosenId || !surface.requestErrorTags.includes('AlreadyExists')) blockers.push('pinned-api-cannot-recover-a-lost-request-id');
  blockers.push('shipped-host-payment-and-restart-support-unverified');
  blockers.push('payment-balance-unit-not-bound-to-the-shipped-host');
  blockers.push('no-verified-runtime-split-and-room-receipt-settlement');
  return { decision: 'no-go', scope: 'cash-work-tip', blockers, cashEnabled: false, accessGranted: false };
}

export async function reportCashTipFeasibility() {
  const pinned = await inspectPinnedPayments();
  return {
    schema: 'dotify.cash-tip-feasibility.v1',
    observed: pinned,
    ...decideCashWorkTip(pinned),
    evidence: 'offline-declarations-and-research-model-only',
    nativePasChanged: false,
    hostMethodsCalled: 0,
    networkCalls: 0,
    paymentsSubmitted: 0
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--json-out' || !args[1])) throw new Error('Usage: product-cash-tip-feasibility.mjs [--json-out path]');
  const report = await reportCashTipFeasibility();
  const text = JSON.stringify(report, null, 2) + '\n';
  if (args.length) await writeFile(args[1], text, { mode: 0o600 });
  console.log(text.trim());
}
