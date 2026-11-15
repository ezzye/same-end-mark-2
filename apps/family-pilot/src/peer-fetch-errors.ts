/** Explicit transport availability failure. Integrity and unclassified errors are never tagged here. */
export class PeerFetchUnavailable extends Error {
    constructor(message: string) { super(message); this.name = 'PeerFetchUnavailable'; }
}

/** A speculative partial source failed its local cancellation handshake. */
export class PartialSupplierUnresponsive extends PeerFetchUnavailable {
 constructor(){super('Partial supplier did not acknowledge cancellation');this.name='PartialSupplierUnresponsive'}
}

/** Bounded transport wait elapsed; phase is diagnostic, not authority to retry. */
export class PeerFetchTimeout extends PeerFetchUnavailable {
 constructor(readonly phase:string='unknown'){super('peer timeout');this.name='PeerFetchTimeout'}
}
