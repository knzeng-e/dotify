import { act, Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CatalogTrack } from '../shared/types';
import { CreateRoomModal } from './CreateRoomModal';
import { JoinRoomModal } from './JoinRoomModal';

// Capture the portal contents while running both forms and their state in React.
let body: ReactNode;
let dismiss: () => void;
vi.mock('./Dialog', () => ({
  Dialog: ({ children, onClose }: { children: ReactNode; onClose: () => void }) => {
    body = children;
    dismiss = onClose;
    return null;
  }
}));
vi.mock('../app/providers', () => ({ useUiFeedback: () => ({}), useWalletContext: () => ({}) }));
vi.mock('../app/providers/NavigationProvider', () => ({ useNavigation: () => ({ activeView: 'listen' }) }));

let root: Root;
const submit = vi.fn();
const track = { id: 'song', title: 'Song', artist: 'Artist' } as CatalogTrack;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {}, matchMedia: () => ({ matches: true }) }));
  root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function controls(children: ReactNode = body): ReactElement[] {
  return Children.toArray(children).flatMap(child =>
    isValidElement<{ children?: ReactNode }>(child) ? [child, ...controls(child.props.children ?? null)] : []
  );
}

function show(kind: 'join' | 'create', displayName = 'Saved', identity = 'guest', code = 'ABC234') {
  const props = { displayName, onClose: () => root.render(null) };
  act(() => {
    root.render(
      kind === 'join' ? (
        <JoinRoomModal key={identity} {...props} joinCode={code} sessionAction='idle' onSetJoinCode={vi.fn()} onJoin={submit} onRetry={vi.fn()} />
      ) : (
        <CreateRoomModal key={identity} {...props} tracks={[track]} initialTrack={track} onOpenRoom={submit} onTrackIntent={vi.fn()} />
      )
    );
  });
}

function nameField() {
  return controls().find(element => element.props.id?.endsWith('-room-name'))!.props;
}

function edit(value: string) {
  act(() => nameField().onChange({ target: { value } }));
}

function confirm(kind: 'join' | 'create') {
  act(() => {
    if (kind === 'join')
      controls()
        .find(element => element.type === 'form')!
        .props.onSubmit({ preventDefault: vi.fn() });
    else
      controls()
        .find(element => element.props.className === 'primary-action wide')!
        .props.onClick();
  });
}

it.each(['join', 'create'] as const)('discards an abandoned %s nickname on dismissal or identity change', kind => {
  show(kind);
  edit('Private draft');
  act(dismiss);
  show(kind);
  expect(nameField().value).toBe('Saved');
  edit('Second draft');
  show(kind, 'Listener', 'other');
  expect(nameField().value).toBe('');
  confirm(kind);
  expect(submit).not.toHaveBeenCalled();
});

it.each(['join', 'create'] as const)('submits the chosen %s nickname once even if a profile arrives late', kind => {
  show(kind, 'Listener');
  show(kind, 'Seed');
  expect(nameField().value).toBe('Seed');
  edit('  My   choice  ');
  show(kind, 'Late profile');
  expect(nameField().value).toBe('  My   choice  ');
  expect(submit).not.toHaveBeenCalled();
  confirm(kind);
  if (kind === 'join') expect(submit).toHaveBeenCalledExactlyOnceWith('ABC234', 'My choice');
  else expect(submit).toHaveBeenCalledExactlyOnceWith(track, expect.anything(), expect.anything(), 'My choice');
});

it('keeps the nickname local while correcting an ambiguous invitation', () => {
  show('join', 'Saved', 'guest', '?room=ABC234&room=BCD345');
  edit('New name');
  confirm('join');
  expect(submit).not.toHaveBeenCalled();
  show('join', 'Saved', 'guest', '#/rooms/BCD345');
  confirm('join');
  expect(submit).toHaveBeenCalledExactlyOnceWith('BCD345', 'New name');
});
