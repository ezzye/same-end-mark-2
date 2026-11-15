/** A local observation. Neither the signed publication time nor a restore time is an arrival. */
export function receiptTime(value: unknown, now = Date.now()): number | undefined {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= now + 60_000
        ? value : undefined;
}

export function earliestReceipt(first?: number | null, second?: number | null): number | undefined {
    const a = receiptTime(first), b = receiptTime(second);
    if (a === undefined) return b;
    return b === undefined ? a : Math.min(a, b);
}
