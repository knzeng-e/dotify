import { CircleAlert, CircleCheckBig, Info, X } from 'lucide-react';
import { useUiFeedback } from '../app/providers/UiFeedbackProvider';
import { localizedNotice, useNoticeCopy } from '../i18n/transactions';

export function ToastRegion() {
  const t = useNoticeCopy();
  const { notices, dismissNotice } = useUiFeedback();
  if (notices.length === 0) return null;

  return (
    <section className='toast-region' aria-label={t('Status messages')} aria-live='polite'>
      {notices.map(notice => {
        const Icon = notice.tone === 'success' ? CircleCheckBig : notice.tone === 'error' ? CircleAlert : Info;
        const { title, message } = localizedNotice(t, notice);
        return (
          <article className='toast-card' data-tone={notice.tone} key={notice.id}>
            <Icon size={18} aria-hidden='true' />
            <div>
              <strong>{title}</strong>
              <p>{message}</p>
            </div>
            <button type='button' className='toast-dismiss' onClick={() => dismissNotice(notice.id)} aria-label={t('Dismiss {title}', { title })}>
              <X size={14} />
            </button>
          </article>
        );
      })}
    </section>
  );
}
