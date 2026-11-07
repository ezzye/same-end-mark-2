/** Scheduling hints only. Speech recognition and these words do not establish a match event. */
export function transcriptEventPriority(text: string): number {
    const words = text.toLowerCase();
    const announcements = words.replace(/\b(?:a|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+goals?\s+(?:each|apiece)\b/g, ' ');
    // Explicit announcements get a chance before score mentions. Equally strong
    // newer speech can still replace them; these hints never verify an event.
    if (/\b(?:final whistle|full[ -]?time|(?:match|game) is over|(?:ends?|concludes?)\s+(?:(?:the|our|this|that)\s+)?(?:[a-z]+\s+){0,2}(?:match|game)|(?:a|another) goal|goal for|scored|scores|scoring|penalt(?:y|ies)|red card)\b/.test(announcements) || /^\s*goal\s*[!.]/.test(announcements)) return 3;
    if (/\bgoals?\b/.test(words)) return 2;
    if (/\b(?:red card|yellow card|booked|booking|saves?|saved|chances?|shots?|woodwork)\b/.test(words)) return 1;
    return 0;
}
