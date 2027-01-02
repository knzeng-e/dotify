import { act, Children, isValidElement, StrictMode, useLayoutEffect, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UiFeedbackProvider, useUiFeedback } from '../app/providers/UiFeedbackProvider';
import type { TransactionFeedback } from '../shared/types';
import type { Dialog } from './Dialog';
import { TransactionModal } from './TransactionModal';

// Keep the real provider and modal lifecycle. Capture the portal's controls in Node.
let dialog: ComponentProps<typeof Dialog>;
vi.mock('./Dialog', () => ({
  Dialog(props: typeof dialog) {
    dialog = props;
    return null;
  }
}));

let root: Root;
let state: ReturnType<typeof useUiFeedback>;
function ObserveFeedback() {
  const value = useUiFeedback();
  useLayoutEffect(() => {
    state = value;
  }, [value]);
  return <TransactionModal inStudio />;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {} }));
  root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
  act(() => {
    root.render(
      <StrictMode>
        <UiFeedbackProvider>
          <ObserveFeedback />
        </UiFeedbackProvider>
      </StrictMode>
    );
  });
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

function failure(run: () => void = vi.fn()): TransactionFeedback {
  return {
    operationId: 'publication:test',
    operationKind: 'publication',
    tone: 'error',
    title: 'Publication needs attention',
    message: 'No track was published.',
    recoveryAction: { label: 'Review deletion', confirmPreparationRemoval: { title: 'Recording in Studio' }, run }
  };
}
function show(feedback: TransactionFeedback) {
  act(() => state.setTransactionFeedback(feedback));
}
function elements(children: ReactNode = dialog.children): ReactElement[] {
  return Children.toArray(children).flatMap(child =>
    isValidElement<{ children?: ReactNode }>(child) ? [child, ...elements(child.props.children ?? null)] : []
  );
}
function button(name: string) {
  return elements().find(node => node.type === 'button' && (node.props.children === name || node.props['aria-label'] === name));
}

it('dismisses an unconfirmed upload without resending the file or minimizing an active job', () => {
  const run = vi.fn();
  const interrupted: TransactionFeedback = {
    operationId: 'publication:test',
    operationKind: 'publication',
    tone: 'error',
    title: 'Upload unconfirmed',
    message: 'Keep Dotify open. Resuming may send the file again.',
    recoveryAction: { label: 'Resume preparation', run }
  };
  show(interrupted);
  show({ ...interrupted });
  expect(button('Resume preparation')).toBeDefined();
  expect(elements().some(node => node.props.className === 'spin')).toBe(false);
  act(button('Close')!.props.onClick);
  expect(state.transactionFeedback).toBeNull();
  expect(state.dismissedPublications.size).toBe(0);
  expect(run).not.toHaveBeenCalled();
});

it('explains what stays, focuses Keep files and consumes one explicit deletion even on a double click', () => {
  const remove = vi.fn();
  show(failure(remove));
  expect(button('Delete preparation')).toBeUndefined();
  const review = button('Review deletion')!.props.onClick;
  act(() => {
    review();
    review();
  });
  expect(remove).not.toHaveBeenCalled();
  expect(elements().find(node => node.props.id === dialog.labelledBy)?.props.children).toBe('Delete this preparation?');
  expect(dialog.historyDismiss).toBe(true);
  expect(dialog.describedBy).toBe('preparation-removal-track preparation-removal-description');
  expect(elements().find(node => node.props.id === 'preparation-removal-track')?.props.children).toBe('Recording in Studio');
  expect(elements().find(node => node.props.id === 'preparation-removal-description')?.props.children).toBe(
    'Dotify will remove this preparation’s files from the queue. Your Studio draft and the original on your device stay intact.'
  );
  expect(dialog.initialFocus).toBeTypeOf('object');
  expect((button('Keep files') as ReactElement & { ref: unknown }).ref).toBe(dialog.initialFocus);
  const confirm = button('Delete preparation')!.props.onClick;
  act(() => {
    confirm();
    confirm();
  });
  expect(remove).toHaveBeenCalledOnce();
  expect(state.transactionFeedback).toBeNull();
});

it('retains the replacement status when deletion starts', () => {
  const pending: TransactionFeedback = {
    operationKind: 'publication',
    operationId: 'publication:test',
    tone: 'pending',
    title: 'Deleting preparation',
    removingPreparation: true,
    message: 'Please wait.'
  };
  show(failure(() => state.setTransactionFeedback(pending)));
  act(button('Review deletion')!.props.onClick);
  act(button('Delete preparation')!.props.onClick);
  expect(state.transactionFeedback).toBe(pending);
  expect(elements().some(node => String(node.props.children).includes('publication checks will continue'))).toBe(false);
  expect(button('Delete preparation')).toBeUndefined();
});

it.each(['Keep files', 'Close transaction feedback', 'dialog dismissal'])('retires the review on %s', exit => {
  const remove = vi.fn();
  const feedback = failure(remove);
  show(feedback);
  act(button('Review deletion')!.props.onClick);
  const stale = button('Delete preparation')!.props.onClick;
  act(exit === 'dialog dismissal' ? dialog.onClose! : button(exit)!.props.onClick);
  expect(state.transactionFeedback).toBeNull();
  show(feedback);
  expect(button('Delete preparation')).toBeUndefined();
  act(button('Review deletion')!.props.onClick);
  act(stale);
  expect(remove).not.toHaveBeenCalled();
});

it.each(['publication:test', 'publication:another'])('requires a new review after replacement by %s', operationId => {
  const first = vi.fn();
  const second = vi.fn();
  show(failure(first));
  act(button('Review deletion')!.props.onClick);
  const stale = button('Delete preparation')!.props.onClick;
  show({ ...failure(second), operationId });
  expect(button('Delete preparation')).toBeUndefined();
  act(button('Review deletion')!.props.onClick);
  act(stale);
  expect(first).not.toHaveBeenCalled();
  expect(second).not.toHaveBeenCalled();
  act(button('Delete preparation')!.props.onClick);
  expect(second).toHaveBeenCalledOnce();
});

it('never offers a removal marked on incompatible feedback or submitted work', () => {
  const txHash = '0x1234';
  const incompatible: Partial<TransactionFeedback>[] = [
    { operationKind: 'payment' },
    { operationKind: 'release-update' },
    { tone: 'pending' },
    { tone: 'success' },
    { txHash },
    { publicationVisibility: 'unconfirmed' },
    { publicationCheck: { approvedAt: 1, next: 'reading' } },
    { steps: [{ label: 'Approval', detail: '', status: 'submitted' }] },
    { steps: [{ label: 'Approval', detail: '', status: 'complete', txHash }] }
  ];
  for (const change of incompatible) {
    show({ ...failure(), ...change });
    expect(button('Review deletion')).toBeUndefined();
    expect(button('Delete preparation')).toBeUndefined();
  }
});

it('does not open a disabled review', () => {
  const feedback = failure();
  show({ ...feedback, recoveryAction: { ...feedback.recoveryAction!, disabled: true } });
  const review = button('Review deletion')!;
  expect(review.props.disabled).toBe(true);
  act(review.props.onClick);
  expect(button('Delete preparation')).toBeUndefined();
  expect(feedback.recoveryAction!.run).not.toHaveBeenCalled();
});

it('leaves normal recovery actions immediate when another task replaces the review', () => {
  const remove = vi.fn();
  const check = vi.fn();
  show(failure(remove));
  act(button('Review deletion')!.props.onClick);
  const stale = button('Delete preparation')!.props.onClick;
  show({ ...failure(), operationKind: 'payment', operationId: 'payment:another', recoveryAction: { label: 'Check access', run: check } });
  act(stale);
  expect(remove).not.toHaveBeenCalled();
  act(button('Check access')!.props.onClick);
  expect(check).toHaveBeenCalledOnce();
});
