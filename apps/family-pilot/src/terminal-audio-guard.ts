/** Enforces the narrow last-fragment exception after byte-level classification. */
export class TerminalAudioGuard {
  private finalizing = false;
  private sawPicture = false;
  private candidate = false;
  private ended = false;

  beginFinalization(): void {
    if (this.finalizing || this.ended) throw Error('Finalization already begun');
    this.finalizing = true;
  }
  observe(kind: 'picture'|'audio-only'): void {
    if (this.ended || this.candidate) throw Error('Fragment follows terminal audio-only candidate');
    if (kind === 'picture') { this.sawPicture = true; return; }
    if (!this.finalizing || !this.sawPicture) throw Error('Audio-only fragment outside finalization');
    this.candidate = true;
  }
  finish(unmatchedVideoPackets: number): boolean {
    if (!this.finalizing || this.ended || !Number.isSafeInteger(unmatchedVideoPackets) || unmatchedVideoPackets < 0) throw Error('Invalid finalization state');
    this.ended = true;
    if (unmatchedVideoPackets) throw Error('Unmatched video packets at end');
    return this.candidate;
  }
}
