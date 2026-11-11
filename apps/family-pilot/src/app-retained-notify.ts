/** Dispatch only for the current room owner and exact retained bridge.
 * Transport/session generations may change without replacing either owner. */
export function createRetainedNotifier<T>(options: {
    current: () => T | undefined;
    owned: () => boolean;
    notify: () => void;
    enqueue?: (fn: () => void) => void;
}) {
    let bridge: T | undefined;
    return {
        bind(value: T) { bridge = value; },
        isCurrent() { return bridge !== undefined && options.owned() && options.current() === bridge; },
        changed() {
            (options.enqueue ?? queueMicrotask)(() => {
                if (bridge !== undefined && options.owned() && options.current() === bridge)
                    options.notify();
            });
        },
    };
}
