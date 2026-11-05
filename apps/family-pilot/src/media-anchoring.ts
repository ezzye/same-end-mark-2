/** Keep browser anchoring disabled only while an owned playing stage follows. */
export function createMediaAnchoring(panel: HTMLElement) {
  const active = new Set<string>();
  return {
    owner(id: string) {
      return (following: boolean) => {
        if (following) active.add(id); else active.delete(id);
        panel.classList.toggle('media-following', active.size > 0);
      };
    },
  };
}
