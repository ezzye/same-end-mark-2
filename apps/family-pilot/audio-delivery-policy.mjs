/** A separate versioned startup snapshot for live-audio selection; hard resource limits remain in code.
 * @typedef {{version:1,enabled:boolean,initialProfile:'aac96'|'aac48mono',downBufferSeconds:number,upBufferSeconds:number,downHoldMs:number,upHoldMs:number,switchCooldownMs:number,historyMs:number,minObjects:number}} AudioDeliverySettings
 */
/** @type {Readonly<AudioDeliverySettings>} */
export const DEFAULT_AUDIO_DELIVERY_POLICY = Object.freeze({ version: 1, enabled: true, initialProfile: 'aac48mono', downBufferSeconds: 3, upBufferSeconds: 3.5, downHoldMs: 250, upHoldMs: 30000, switchCooldownMs: 15000, historyMs: 10000, minObjects: 6 });
const disabled = Object.freeze({ ...DEFAULT_AUDIO_DELIVERY_POLICY, enabled: false });
const ranges = { downBufferSeconds: [1, 4], upBufferSeconds: [2, 12], downHoldMs: [0, 3000], upHoldMs: [15000, 120000], switchCooldownMs: [5000, 120000], historyMs: [5000, 30000], minObjects: [3, 32] };
/** Unknown settings disable the optional path atomically. @param {unknown} value @returns {Readonly<AudioDeliverySettings>} */
export function audioDeliverySettings(value) {
    if (value === undefined)
        return DEFAULT_AUDIO_DELIVERY_POLICY;
    try {
        if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
            return disabled;
        const names = Object.keys(DEFAULT_AUDIO_DELIVERY_POLICY), properties = Object.getOwnPropertyDescriptors(value);
        if (Reflect.ownKeys(properties).length !== names.length || names.some(k => !Object.hasOwn(properties, k) || !Object.hasOwn(properties[k], 'value') || !properties[k].enumerable))
            return disabled;
        const copy = Object.fromEntries(names.map(k => [k, properties[k].value]));
        if (copy.version !== 1 || typeof copy.enabled !== 'boolean' || !['aac96', 'aac48mono'].includes(copy.initialProfile))
            return disabled;
        for (const [k, [min, max]] of Object.entries(ranges))
            if (typeof copy[k] !== 'number' || !Number.isFinite(copy[k]) || copy[k] < min || copy[k] > max || !k.endsWith('Seconds') && !Number.isSafeInteger(copy[k]))
                return disabled;
        if (copy.upBufferSeconds < copy.downBufferSeconds + .5)
            return disabled;
        return Object.freeze(/** @type {AudioDeliverySettings} */ (copy));
    }
    catch {
        return disabled;
    }
}
/** @param {unknown} raw @returns {Readonly<AudioDeliverySettings>} */
export function audioDeliverySettingsFromJson(raw) { if (raw === undefined || raw === '')
    return DEFAULT_AUDIO_DELIVERY_POLICY; if (typeof raw !== 'string' || raw.length > 2048)
    return disabled; try {
    return audioDeliverySettings(JSON.parse(raw));
}
catch {
    return disabled;
} }
