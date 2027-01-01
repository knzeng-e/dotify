import { Clipboard, Download, RefreshCcw } from 'lucide-react';
import { useEffect, useReducer, useState } from 'react';

import { isProductGuestOrigin } from '../../shared/product-guest-origin.mjs';
import { useUiFeedback } from '../app/providers/UiFeedbackProvider';
import {
  bindCurrentProductRoom,
  bindProductRoomSmokeCandidate,
  buildProductRoomSmokeEvidence,
  captureProductRoomSmoke,
  clearProductRoomSmokeDraft,
  PRODUCT_ROOM_GUEST_CONSENT,
  productRoomSmokeComplete,
  readProductRoomSmokeDraft,
  serializeProductRoomSmokeEvidence,
  updateProductRoomSmokeDraft,
  validProductHostVersion,
  validProductRoomCode,
  type ProductRoomGuestCheck,
  type ProductRoomHostSurface,
  type ProductRoomSmokeContext,
  type ProductRoomSmokeDraft
} from '../features/productHost/productRoomSmokeEvidence';
import { getRoomQualityTelemetrySnapshot } from '../features/rooms/roomQualityTelemetry';
import { statusTextForTone } from '../features/observability/productionReadiness';
import { useAppCopy } from '../i18n/app';
import { EndpointRow } from '../shared/ui/EndpointRow';
import { normalizeIpfsCid } from '../shared/utils/ipfsCid';

type ProductRoomSmokeEvidencePanelProps = {
  context: ProductRoomSmokeContext;
};

export function ProductRoomSmokeEvidencePanel({ context }: ProductRoomSmokeEvidencePanelProps) {
  const { pushNotice } = useUiFeedback();
  const t = useAppCopy();
  const [draft, setDraft] = useState<ProductRoomSmokeDraft | null>(() => readProductRoomSmokeDraft());
  const [deployedCid, setDeployedCid] = useState(() => draft?.candidate.deployedCid ?? '');
  const [guestOriginInput, setGuestOriginInput] = useState(() => draft?.guestOrigin ?? '');
  const [guestCheck, setGuestCheck] = useState<ProductRoomGuestCheck | null>(null);
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  const normalizedInputCid = normalizeIpfsCid(deployedCid);
  const candidateActive = Boolean(
    draft &&
    draft.candidate.gitSha === context.buildSha &&
    draft.candidate.productAppVersion === context.productAppVersion &&
    draft.candidate.deployedCid === normalizedInputCid
  );
  const capture = draft ? captureProductRoomSmoke(context, draft, getRoomQualityTelemetrySnapshot(), guestCheck) : null;
  const evidence = capture?.evidence;
  const guest = candidateActive ? capture?.guest : null;
  const showConsent = guest && !(guest.guestWalletlessObserved && guest.guestHeardAudio && guest.guestInSync);
  const complete = candidateActive && evidence && productRoomSmokeComplete(evidence);

  useEffect(() => {
    if (guestCheck && guest !== guestCheck) setGuestCheck(null);
  }, [guest, guestCheck]);

  useEffect(() => {
    const clearGuest = () => setGuestCheck(null);
    window.addEventListener('dotify:room-quality', refresh);
    window.addEventListener('pagehide', clearGuest);
    window.document.addEventListener('visibilitychange', clearGuest);
    return () => {
      window.removeEventListener('dotify:room-quality', refresh);
      window.removeEventListener('pagehide', clearGuest);
      window.document.removeEventListener('visibilitychange', clearGuest);
    };
  }, []);

  function bindCandidate() {
    const next = bindProductRoomSmokeCandidate(context, deployedCid);
    if (!next) {
      pushNotice({ tone: 'error', title: 'Candidate unavailable', message: 'Use the full build SHA, Product app version, and exact deployment CID.' });
      return;
    }
    setDraft(next);
    setGuestCheck(null);
    setDeployedCid(next.candidate.deployedCid);
    setGuestOriginInput(next.guestOrigin);
    pushNotice({
      tone: 'success',
      title: next.roomId ? t('Room capture restored') : t('Candidate ready'),
      message: next.roomId ? t('This room is ready for a new check.') : t('Open a new room, then choose it here.')
    });
  }

  function bindRoom() {
    const next = bindCurrentProductRoom(context.roomId);
    if (!next) {
      pushNotice({ tone: 'error', title: t('No hosted room'), message: t('First bind the deployment, then open a new room.') });
      return;
    }
    setDraft(next);
    setGuestCheck(null);
    pushNotice({ tone: 'success', title: t('Room capture started'), message: t('Invite one person using the room link.') });
  }

  function update(patch: Parameters<typeof updateProductRoomSmokeDraft>[0]) {
    const next = updateProductRoomSmokeDraft(patch);
    setDraft(next);
    if (!next || next.hostSurface !== draft?.hostSurface || next.hostVersion !== draft.hostVersion || next.guestOrigin !== draft.guestOrigin) {
      setGuestCheck(null);
    }
    if (!next) {
      pushNotice({
        tone: 'error',
        title: t('Capture stopped'),
        message: t('Check the build, Host version and browser storage, then bind the deployment again.')
      });
    }
  }

  function editGuestOrigin(value: string) {
    setGuestOriginInput(value);
    update({ guestOrigin: isProductGuestOrigin(value) ? value : '' });
  }

  function observe(key: 'guestWalletlessObserved' | 'guestHeardAudio' | 'guestInSync', checked: boolean) {
    if (guest?.connection.active !== true || window.document.hidden) return;
    setGuestCheck({ ...guest, [key]: checked });
  }

  function currentEvidence() {
    if (!candidateActive || !draft) return '';
    const current = buildProductRoomSmokeEvidence(
      context,
      draft,
      getRoomQualityTelemetrySnapshot(),
      new Date(),
      window.document.hidden ? null : (guest ?? null)
    );
    return serializeProductRoomSmokeEvidence(current);
  }

  async function copyEvidence() {
    const serializedEvidence = currentEvidence();
    if (!serializedEvidence) return;
    try {
      await navigator.clipboard.writeText(serializedEvidence);
      pushNotice({ tone: 'success', title: t('Room evidence copied'), message: t('The clipboard contains a private invitation.') });
    } catch {
      pushNotice({ tone: 'error', title: 'Copy failed', message: 'The host blocked clipboard access. Download the JSON instead.' });
    }
  }

  function downloadEvidence() {
    const serializedEvidence = currentEvidence();
    if (!serializedEvidence) return;
    const blob = new Blob([serializedEvidence], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `dotify-product-room-smoke-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function resetEvidence() {
    const cleared = clearProductRoomSmokeDraft();
    setDraft(null);
    setDeployedCid('');
    setGuestOriginInput('');
    setGuestCheck(null);
    if (!cleared) {
      pushNotice({
        tone: 'error',
        title: t('Capture stopped'),
        message: t('The browser could not clear the saved capture. Close this tab before starting again.')
      });
      return;
    }
    pushNotice({ tone: 'info', title: t('Room evidence reset'), message: t('Clearing this tab leaves exported copies intact.') });
  }

  return (
    <div className='product-smoke' aria-labelledby='product-room-smoke-title'>
      <div className='product-smoke-head'>
        <div>
          <strong id='product-room-smoke-title'>{t('Product room smoke')}</strong>
          <span>{draft?.roomId ? t('Room {id}', { id: draft.roomId }) : t('No room capture active')}</span>
        </div>
        <span className='readiness-summary' data-tone={complete ? 'ok' : 'warning'}>
          {complete ? t('Evidence complete') : t('Capture pending')}
        </span>
      </div>

      <div className='product-smoke-context'>
        <code>{context.productId}</code>
        <span>{context.productHostStatus}</span>
        <span>
          {context.mode === 'host' && context.roomId
            ? t('Guests in the Room · {count}', { count: context.listenerCount })
            : t('First bind the deployment, then open a new room.')}
        </span>
      </div>

      <div className='product-smoke-candidate'>
        <label htmlFor='product-room-smoke-cid'>{t('Deployed executable CID')}</label>
        <input
          id='product-room-smoke-cid'
          type='text'
          value={deployedCid}
          onChange={event => {
            setDeployedCid(event.currentTarget.value);
            setGuestCheck(null);
          }}
          placeholder='bafy…'
          autoCapitalize='none'
          autoCorrect='off'
          spellCheck={false}
        />
        <small>{t('Before opening a room, enter the same CID as for the payment check. The report includes the invitation link. Keep it private.')}</small>
        <button className='secondary-action compact-action' type='button' onClick={bindCandidate}>
          {candidateActive ? t('Deployment bound') : t('Use this deployment')}
        </button>
      </div>

      <div className='product-smoke-candidate'>
        <label htmlFor='product-room-host-surface'>{t('Product host surface')}</label>
        <select
          id='product-room-host-surface'
          value={draft?.hostSurface ?? ''}
          disabled={!candidateActive}
          onChange={event => update({ hostSurface: (event.currentTarget.value || null) as ProductRoomHostSurface | null })}
        >
          <option value=''>{t('Choose the tested surface')}</option>
          <option value='product-desktop'>Product Desktop</option>
          <option value='product-web-gateway'>Product Web gateway</option>
        </select>
        <label htmlFor='product-room-host-version'>{t('Host version from the payment check')}</label>
        <input
          id='product-room-host-version'
          type='text'
          aria-invalid={Boolean(draft?.hostVersion && !validProductHostVersion(draft.hostVersion))}
          value={draft?.hostVersion ?? ''}
          disabled={!candidateActive}
          onChange={event => update({ hostVersion: event.currentTarget.value })}
          placeholder='1.2.3'
        />
        <label htmlFor='product-room-guest-origin'>{t('Guest browser origin')}</label>
        <input
          id='product-room-guest-origin'
          type='url'
          aria-invalid={Boolean(guestOriginInput && !isProductGuestOrigin(guestOriginInput))}
          value={guestOriginInput}
          disabled={!candidateActive}
          onChange={event => editGuestOrigin(event.currentTarget.value)}
          placeholder='https://muzinga.netlify.app'
          autoComplete='off'
          autoCapitalize='none'
          autoCorrect='off'
          spellCheck={false}
        />
        <button
          className='secondary-action compact-action'
          type='button'
          disabled={!candidateActive || context.mode !== 'host' || !validProductRoomCode(context.roomId)}
          onClick={bindRoom}
        >
          {draft?.roomId === context.roomId && context.roomId ? t('Room {id} bound', { id: context.roomId }) : t('Use current hosted room')}
        </button>
      </div>

      {showConsent && (
        <div className='product-smoke-candidate' id='product-room-smoke-consent'>
          {t(PRODUCT_ROOM_GUEST_CONSENT)}
          <small>{t('Verify while this panel stays visible. A new guest or a hidden panel clears guest confirmations.')}</small>
        </div>
      )}
      <div
        className='product-smoke-observations'
        role='group'
        aria-label={t('Guest device observations')}
        aria-describedby={showConsent ? 'product-room-smoke-consent' : undefined}
      >
        <label className='product-smoke-observation'>
          <input
            type='checkbox'
            checked={draft?.hostSharedCanonicalUrl ?? false}
            disabled={!candidateActive || !draft?.roomId}
            onChange={event => update({ hostSharedCanonicalUrl: event.currentTarget.checked })}
          />
          <span>{t('I shared the canonical room link')}</span>
        </label>
        <label className='product-smoke-observation'>
          <input
            type='checkbox'
            checked={guest?.guestWalletlessObserved ?? false}
            disabled={!guest}
            onChange={event => observe('guestWalletlessObserved', event.currentTarget.checked)}
          />
          <span>{t('The guest joined without an account')}</span>
        </label>
        <label className='product-smoke-observation'>
          <input
            type='checkbox'
            checked={guest?.guestHeardAudio ?? false}
            disabled={!guest}
            onChange={event => observe('guestHeardAudio', event.currentTarget.checked)}
          />
          <span>{t('The guest heard the shared audio')}</span>
        </label>
        <label className='product-smoke-observation'>
          <input
            type='checkbox'
            checked={guest?.guestInSync ?? false}
            disabled={!guest}
            onChange={event => observe('guestInSync', event.currentTarget.checked)}
          />
          <span>{t('The guest player showed In sync')}</span>
        </label>
      </div>

      {evidence && (
        <div className='readiness-list product-smoke-checks' aria-live='polite'>
          {evidence.checks.map(check => (
            <EndpointRow
              key={check.id}
              label={t.known(check.label)}
              value={
                <div className='readiness-check-value'>
                  <span className='readiness-check-state' data-tone={check.tone}>
                    {statusTextForTone(check.tone)}
                  </span>
                  {check.detail !== PRODUCT_ROOM_GUEST_CONSENT && <p>{t.known(check.detail)}</p>}
                </div>
              }
            />
          ))}
        </div>
      )}

      <div className='product-smoke-actions'>
        <button className='secondary-action compact-action' type='button' disabled={!candidateActive || !evidence} onClick={() => void copyEvidence()}>
          <Clipboard size={15} />
          {t('Copy JSON')}
        </button>
        <button className='secondary-action compact-action' type='button' disabled={!candidateActive || !evidence} onClick={downloadEvidence}>
          <Download size={15} />
          {t('Download JSON')}
        </button>
        <button className='secondary-action compact-action' type='button' onClick={resetEvidence}>
          <RefreshCcw size={15} />
          {t('Reset')}
        </button>
      </div>
    </div>
  );
}
