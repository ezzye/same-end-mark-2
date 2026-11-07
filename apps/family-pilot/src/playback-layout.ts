/** Keep nested playback UI writes inside one synchronous, owned layout. */
export function createPlaybackLayout(scroll: {layout(change: () => void): void}) {
    let depth = 0;
    return (change: () => void) => {
        if (depth > 0) {
            change();
            return;
        }
        scroll.layout(() => {
            depth++;
            try {
                change();
            } finally {
                depth--;
            }
        });
    };
}
