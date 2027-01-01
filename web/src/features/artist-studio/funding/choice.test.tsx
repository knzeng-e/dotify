import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import StudioFunding from './StudioFunding';

const hosted = vi.hoisted(() => vi.fn());
vi.mock('../../../services/pinata', () => ({ isBackendConfigured: hosted }));

it.each([true, false])('identifies the writer before attachment and while editing, hosted=%s', service => {
  hosted.mockReturnValue(service);
  const title = service ? 'Dotify · real upload' : 'Demo allowance · real upload';
  const notice = service ? 'Dotify uses its own storage allowance.' : 'Choosing a cover may make it public right away.';
  const choose = vi.fn();
  const choice = renderToStaticMarkup(<StudioFunding realUpload={false} busy={false} onChooseUpload={choose} />);
  expect(choice).toContain(title);
  expect(choice).toContain(notice);
  expect(choice).toContain('My artist account · local simulation');
  expect(choice).not.toContain('type="file"');
  const editing = renderToStaticMarkup(<StudioFunding realUpload busy onChooseUpload={choose} />);
  expect(editing).toContain(title);
  expect(editing).toContain('disabled');
  expect(editing).not.toContain('My artist account · local simulation');
  expect(choose).not.toHaveBeenCalled();
});
