import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { openSheetHistory } from '../app/sheetHistory';

type DialogProps = {
  backdropClassName?: string;
  children: ReactNode;
  className?: string;
  dataAttributes?: Record<string, string | number | boolean | undefined>;
  describedBy?: string;
  dismissible?: boolean;
  /** A stable destination when a live update removes the opening control. */
  fallbackFocus?: RefObject<HTMLElement>;
  historyDismiss?: boolean;
  labelledBy: string;
  initialFocus?: 'dialog' | 'first' | RefObject<HTMLElement>;
  onClose?: () => void;
  open?: boolean;
  size?: 'compact' | 'default' | 'wide';
  tone?: 'pending' | 'success' | 'error';
};

function getFocusableElements(dialog: HTMLDivElement | null) {
  if (!dialog) return [] as HTMLElement[];
  return Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), details > summary:first-of-type, [tabindex]:not([tabindex="-1"])'
    )
  ).filter(element => element.getClientRects().length > 0 || element === document.activeElement);
}

export function Dialog({
  backdropClassName,
  children,
  className,
  dataAttributes,
  describedBy,
  dismissible = true,
  fallbackFocus,
  historyDismiss = false,
  labelledBy,
  initialFocus = 'first',
  open = true,
  onClose,
  size = 'default',
  tone
}: DialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const dataProps = Object.fromEntries(
    Object.entries(dataAttributes ?? {})
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [`data-${key}`, String(value)])
  );

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (open && historyDismiss && dismissible) return openSheetHistory(() => onCloseRef.current?.());
  }, [open, historyDismiss, dismissible]);

  useEffect(() => {
    if (!open) return;
    const previousActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const fallbackTarget = fallbackFocus?.current;
    const previousOverflow = document.body.style.overflow;
    const appRoot = document.getElementById('root');
    const previousAriaHidden = appRoot?.getAttribute('aria-hidden') ?? null;
    const previouslyInert = appRoot?.hasAttribute('inert');
    document.body.style.overflow = 'hidden';
    // Dotify currently opens one dialog at a time. If nested dialogs are later
    // allowed, replace this restore logic with a stack-aware aria-hidden manager.
    appRoot?.setAttribute('aria-hidden', 'true');
    appRoot?.setAttribute('inert', '');

    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      // A tap or an explicitly focused form control may beat this frame. Do
      // not steal that focus or reset a scroll the user has already started.
      if (dialog.contains(document.activeElement)) return;
      dialog.scrollTop = 0;
      const focusable = getFocusableElements(dialog);
      // A field can request focus here, after we have captured the opener.
      const requested = typeof initialFocus === 'object' ? initialFocus.current : null;
      const first = requested && focusable.includes(requested) ? requested : focusable[0];
      (initialFocus === 'dialog' ? dialog : (first ?? dialog)).focus({ preventScroll: true });
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (dismissible) onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = getFocusableElements(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === dialog || active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (!previouslyInert) appRoot?.removeAttribute('inert');
      if (previousAriaHidden === null) {
        appRoot?.removeAttribute('aria-hidden');
      } else {
        appRoot?.setAttribute('aria-hidden', previousAriaHidden);
      }
      previousActive?.focus({ preventScroll: true });
      // Rotation can hide the opener without removing it. A responsive
      // toolbar can nominate a sibling that remains visible in both layouts.
      if (document.activeElement !== previousActive) {
        const target = fallbackTarget ?? previousActive?.parentElement?.querySelector<HTMLElement>(':scope > [data-dialog-fallback]');
        target?.focus({ preventScroll: true });
      }
    };
  }, [open, dismissible, initialFocus, fallbackFocus]);

  const modal = (
    <div
      className={['modal-backdrop', backdropClassName].filter(Boolean).join(' ')}
      role='presentation'
      hidden={!open}
      style={open ? undefined : { display: 'none' }}
      onClick={event => {
        if (dismissible && event.target === event.currentTarget) onCloseRef.current?.();
      }}
    >
      <div
        className={['modal-card', className].filter(Boolean).join(' ')}
        {...dataProps}
        data-size={size}
        data-tone={tone}
        role='dialog'
        aria-modal='true'
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        ref={dialogRef}
      >
        {children}
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
