import { useStudioCopy } from '../../i18n/studioViews';
import { BadgeCheck, LockKeyhole } from 'lucide-react';
import { PanelTitle } from '../../shared/ui/PanelTitle';
import { EndpointRow } from '../../shared/ui/EndpointRow';
import { getBlockscoutAddressUrl } from '../../shared/utils/explorer';
import { shorten } from '../../shared/utils/format';
import type { TrackInfo } from '../../shared/types';

type AdvancedTabProps = {
  factoryAddress: `0x${string}` | undefined;
  directoryAddress: `0x${string}` | undefined;
  activeEvmAddress: `0x${string}`;
  artistRuntimeAddress: `0x${string}` | null;
  fileHash: `0x${string}` | '';
  audioCID: string;
  coverCID: string;
  trackInfo: TrackInfo | null;
};

export function AdvancedTab({
  factoryAddress,
  directoryAddress,
  activeEvmAddress,
  artistRuntimeAddress,
  fileHash,
  audioCID,
  coverCID,
  trackInfo
}: AdvancedTabProps) {
  const t = useStudioCopy();
  return (
    <section className='content-grid artist-grid'>
      <div className='doc-panel contract-panel'>
        <PanelTitle icon={LockKeyhole} title={t('Technical details')} meta={artistRuntimeAddress ? t('ready') : t('pending')} />
        <div className='stack-list'>
          <EndpointRow
            label={t('Factory')}
            value={
              factoryAddress ? (
                <div className='endpoint-link-stack'>
                  <a className='verify-link' href={getBlockscoutAddressUrl(factoryAddress)} target='_blank' rel='noreferrer'>
                    {shorten(factoryAddress, 12)}
                  </a>
                  <small>{t('Verify on Blockscout.')}</small>
                </div>
              ) : (
                t('not deployed')
              )
            }
          />
          <EndpointRow
            label={t('Directory')}
            value={
              directoryAddress ? (
                <a className='verify-link' href={getBlockscoutAddressUrl(directoryAddress)} target='_blank' rel='noreferrer'>
                  {shorten(directoryAddress, 12)}
                </a>
              ) : (
                t('not deployed')
              )
            }
          />
          <EndpointRow
            label={t('Artist wallet')}
            value={
              <a className='verify-link' href={getBlockscoutAddressUrl(activeEvmAddress)} target='_blank' rel='noreferrer'>
                {shorten(activeEvmAddress, 12)}
              </a>
            }
          />
          <EndpointRow
            label={t('Artist profile')}
            value={
              artistRuntimeAddress ? (
                <a className='verify-link' href={getBlockscoutAddressUrl(artistRuntimeAddress)} target='_blank' rel='noreferrer'>
                  {shorten(artistRuntimeAddress, 12)}
                </a>
              ) : (
                t('not registered')
              )
            }
          />
          <EndpointRow label={t('Content hash')} value={fileHash ? shorten(fileHash, 18) : '0x'} />
          <EndpointRow label={t('Audio CID')} value={audioCID ? shorten(audioCID, 18) : t('pending…')} />
          <EndpointRow label={t('Catalog entry')} value={trackInfo?.metadataRef || t('not published')} />
          <EndpointRow label={t('Cover CID')} value={coverCID ? shorten(coverCID, 18) : t('pending…')} />
        </div>
      </div>

      <div className='doc-panel'>
        <PanelTitle icon={BadgeCheck} title={t('Capabilities')} meta={t('culture layer')} />
        <div className='stack-list'>
          <EndpointRow label={t('Artist identity')} value={t('Wallet address')} />
          <EndpointRow label={t('Portable catalog entry')} value={t('Open metadata format')} />
        </div>
      </div>
    </section>
  );
}
