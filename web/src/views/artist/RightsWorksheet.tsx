import { useState, type FormEvent, type ChangeEvent } from 'react';
import { Download, FileMusic, FolderLock } from 'lucide-react';
import type { CatalogTrack } from '../../shared/types';
import { useWalletContext } from '../../app/providers';

type Fields = {
  work: string;
  iswc: string;
  writers: string;
  recordingAuthority: string;
  use: string;
  territory: string;
  period: string;
  administrator: string;
};

function WorksheetForm({ track, chainId, onClose }: { track: CatalogTrack; chainId: number | null; onClose: () => void }) {
  const [fields, setFields] = useState<Fields>({
    work: track.title,
    iswc: '',
    writers: '',
    recordingAuthority: '',
    use: '',
    territory: '',
    period: '',
    administrator: ''
  });
  const [file, setFile] = useState('');
  function field(key: keyof Fields) {
    return {
      value: fields[key],
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setFields(previous => ({ ...previous, [key]: event.target.value }));
        setFile('');
      }
    };
  }
  function download() {
    const url = URL.createObjectURL(new Blob([file], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.download = 'dotify-private-rights.json';
    anchor.href = url;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function prepare(event: FormEvent) {
    event.preventDefault();
    if (!fields.work.trim()) return;
    const value = (key: keyof Fields) => fields[key].trim() || null;
    setFile(
      JSON.stringify(
        {
          schema: 'dotify.private-rights-worksheet.v1',
          status: 'prepared',
          release: { chainId, id: track.id, title: track.title, performer: track.artist, metadataRef: track.metadataRef },
          composition: { title: value('work'), iswc: value('iswc'), declaredContributors: value('writers') },
          recording: { declaredAuthority: value('recordingAuthority') },
          mandate: { intendedAdministrator: value('administrator'), use: value('use'), territory: value('territory'), period: value('period') }
        },
        null,
        2
      )
    );
  }
  return (
    <form className='rights-worksheet-form' onSubmit={prepare}>
      <p>These details stay in this form until you save a file. Closing the worksheet discards your entries.</p>
      <fieldset>
        <legend>Composition</legend>
        <label>
          Work title
          <input className='field' {...field('work')} maxLength={200} required pattern='.*\S.*' />
        </label>
        <label>
          ISWC, if assigned
          <input className='field' {...field('iswc')} maxLength={24} />
        </label>
        <label className='wide'>
          Writers and composers
          <textarea className='field' {...field('writers')} maxLength={2000} placeholder='Names or stage names, roles and agreed authorship shares if known' />
        </label>
      </fieldset>
      <fieldset>
        <legend>Recording and permissions</legend>
        <label className='wide'>
          Who controls this recording?
          <input className='field' {...field('recordingAuthority')} maxLength={300} />
        </label>
        <label>
          Permitted use
          <input className='field' {...field('use')} maxLength={200} placeholder='e.g. on-demand listening' />
        </label>
        <label>
          Territory
          <input className='field' {...field('territory')} maxLength={200} />
        </label>
        <label>
          Period of authority
          <input className='field' {...field('period')} maxLength={120} />
        </label>
        <label>
          Intended administrator
          <input className='field' {...field('administrator')} maxLength={200} placeholder='e.g. self-administered or SACEM' />
        </label>
      </fieldset>
      <div className='modal-actions'>
        <button type='button' className='secondary-action' onClick={onClose}>
          Discard worksheet
        </button>
        <button className='primary-action' type='submit'>
          Preview private file
        </button>
      </div>
      {file && (
        <div className='worksheet-preview'>
          <label>
            Prepared file
            <textarea className='field' readOnly rows={7} value={file} />
          </label>
          <p>Only share this file with the intended recipient. Filing and acknowledgement take place separately.</p>
          <button type='button' className='secondary-action' onClick={download}>
            <Download size={16} aria-hidden='true' /> Save private file
          </button>
        </div>
      )}
    </form>
  );
}

export function RightsWorksheet({ track }: { track: CatalogTrack }) {
  const wallet = useWalletContext();
  const [open, setOpen] = useState(false);
  return (
    <section className='rights-worksheet' aria-label='Private rights worksheet'>
      <div className='rights-worksheet-heading'>
        <FolderLock size={24} aria-hidden='true' />
        <div>
          <h3>Private rights worksheet</h3>
          <p>Prepare the composition credits and permissions for this recording.</p>
        </div>
      </div>
      {open ? (
        <WorksheetForm
          key={JSON.stringify([track.id, track.metadataRef, wallet.expectedChainId, wallet.listenerEvmAddress])}
          track={track}
          chainId={wallet.expectedChainId ?? null}
          onClose={() => setOpen(false)}
        />
      ) : (
        <button type='button' className='secondary-action' onClick={() => setOpen(true)}>
          <FileMusic size={16} aria-hidden='true' /> Prepare worksheet
        </button>
      )}
    </section>
  );
}
