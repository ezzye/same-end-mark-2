/** Explicit transport availability failure. Integrity and unclassified errors are never tagged here. */
export class PeerFetchUnavailable extends Error {
    constructor(message: string) { super(message); this.name = 'PeerFetchUnavailable'; }
}
