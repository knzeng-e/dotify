import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CoverImage } from './CoverImage';

const root = `https://gateway.example/ipfs/bafy${'a'.repeat(50)}`;

describe('cover image delivery', () => {
  it.each(['cover/640.webp', '640.webp'])('does not start a parallel browser read for immutable %s', file => {
    const markup = renderToStaticMarkup(<CoverImage src={`${root}/${file}`} alt='Artist cover' sizes='44px' />);
    expect(markup).toContain('src="data:image/svg+xml;utf8,');
    expect(markup).not.toContain('srcSet=');
    expect(markup).not.toContain('gateway.example');
    expect(markup).toContain('alt="Artist cover"');
    expect(markup).toContain('loading="lazy"');
    expect(markup).toContain('decoding="async"');
    expect(markup).toContain('data-cover-loaded="true"');
  });

  it('keeps eager hero artwork local until its measured variant is known', () => {
    const markup = renderToStaticMarkup(<CoverImage src={`${root}/cover/640.webp`} loading='eager' fetchPriority='high' />);
    expect(markup).toContain('loading="eager"');
    expect(markup).toContain('fetchpriority="high"');
    expect(markup).not.toContain('gateway.example');
  });

  it('leaves legacy single pins and mutable covers on native image loading', () => {
    const legacy = renderToStaticMarkup(<CoverImage src={root} />);
    expect(legacy).toContain(`src="${root}"`);
    expect(legacy).not.toContain('srcSet=');
    const mutable = renderToStaticMarkup(<CoverImage src='https://artist.example/cover/640.webp' sizes='96px' />);
    expect(mutable).toContain('src="https://artist.example/cover/640.webp"');
    expect(mutable).toContain('srcSet="https://artist.example/cover/64.webp 64w');
    expect(mutable).toContain('sizes="96px"');
  });
});
