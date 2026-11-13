// One-based positions in the already validated transcript array, never source IDs.
export function validateFreshRefs(value, count) {
 if (!Array.isArray(value) || value.length < 1 || value.length > count ||
     value.some(n => !Number.isSafeInteger(n) || n < 1 || n > count) ||
     new Set(value).size !== value.length) throw Error('Invalid fresh references');
 return value;
}
