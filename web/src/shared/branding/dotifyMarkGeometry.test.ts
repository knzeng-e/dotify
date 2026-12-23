import { describe, expect, it } from 'vitest';
import lockup from '../../assets/lagon/dotify.svg?raw';
import favicon from '../../assets/lagon/favicon.svg?raw';
import icon from '../../assets/lagon/icon.svg?raw';
import mark from '../../assets/lagon/logo.svg?raw';
import { dotifyNotePath, dotifyOrbit } from './dotifyMarkGeometry';

describe('the Lagon mark', () => {
  for (const [surface, svg] of Object.entries({ lockup, favicon, icon, mark })) {
    it(`keeps the six dots and the system player's eighth note in the ${surface}`, () => {
      expect(svg.split(dotifyNotePath)).toHaveLength(2);
      expect(dotifyOrbit).toHaveLength(6);
      for (const [x, y, rx, ry, angle] of dotifyOrbit) {
        expect(svg).toContain(`cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${angle} ${x} ${y})"`);
      }
      expect(svg).not.toMatch(/<(image|text|script)\b|(?:href|src)=/);
    });
  }
});
