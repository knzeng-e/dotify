/** The public manifest limits UTF-16 code units. LibMusicBounds separately
 * limits encoded bytes. Reject any text the two readers cannot reproduce. */
export type ReleaseDetails = { title: string; artistName: string; description: string };

export function normalizeReleaseDetails(input: ReleaseDetails): ReleaseDetails {
  return { title: input.title.trim(), artistName: input.artistName.trim(), description: input.description.trim() };
}

export function releaseDetailsErrors(input: ReleaseDetails): Partial<Record<keyof ReleaseDetails, string>> {
  const details = normalizeReleaseDetails(input);
  const errors: Partial<Record<keyof ReleaseDetails, string>> = {};
  const fields = [
    ['title', 200, 800, 'Add a title before publishing.', 'Shorten the title before publishing.'],
    ['artistName', 200, 800, 'Add your artist name before publishing.', 'Shorten your artist name before publishing.'],
    ['description', 2000, 8000, 'Add a short note in About this track before publishing.', 'Shorten About this track before publishing.']
  ] as const;
  const invalid = {
    title: 'A character in the title can’t be saved. Try retyping it.',
    artistName: 'A character in the artist name can’t be saved. Try retyping it.',
    description: 'A character in the track note can’t be saved. Try retyping it.'
  };
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  for (const [field, maxLength, maxBytes, missing, tooLong] of fields) {
    const value = details[field];
    if (!value) errors[field] = missing;
    else if (value.length > maxLength) errors[field] = tooLong;
    else {
      const bytes = encoder.encode(value);
      if (bytes.byteLength > maxBytes) errors[field] = tooLong;
      else if (value.includes('\0') || decoder.decode(bytes) !== value) errors[field] = invalid[field];
    }
  }
  return errors;
}

export function releaseDetailsPreflightError(input: ReleaseDetails): string | null {
  return Object.values(releaseDetailsErrors(input))[0] ?? null;
}
