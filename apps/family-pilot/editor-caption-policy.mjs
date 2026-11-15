// Compare the proposed caption with a cited utterance. A list of names cannot
// tell who passed to whom, and a bag of words loses qualifications and roles.
export function groundedEditorCaption(caption, cited, profile) {
  const clean = text => text.trim().replace(/\s+/gu, ' ');
  const copy = clean(caption);
  if (cited.length !== 1) return false;
  const [{transcript, quote}] = cited;
  const spoken = clean(transcript.text);
  // The visible source must contain the complete account, including any
  // question, late qualification or reversal within this audio sample.
  if (clean(quote) !== spoken || !/[.!?]$/u.test(spoken)) return false;
  if (copy === spoken) return true;

  let shorter = spoken.replace(/^Well,\s+(\p{L})/u, (_, first) => first.toUpperCase());
  if (profile === 'football') {
    shorter = shorter.replace(/\bplays a pass to\b/gu, 'passes to')
      .replace(/\btakes a shot at goal\b/gu, 'shoots at goal')
      .replace(/\bmakes a save(?=[.!?]$)/gu, 'saves');
  }
  return copy === shorter;
}
