export function automaticFollowingEligible(state:{viewer:boolean;connected:boolean;visible:boolean;reading:boolean;enabled:boolean;highlights:boolean;suspended:boolean;userPaused:boolean;manual:boolean;programmePaused:boolean}) {
 return state.viewer&&state.connected&&state.visible&&!state.reading&&state.enabled&&state.highlights&&!state.suspended&&!state.userPaused&&!state.manual&&!state.programmePaused;
}

/** Keep browser anchoring off while a media stage or the automatic stream owns following. */
export function createMediaAnchoring(panel: HTMLElement) {
  const active = new Set<string>();
  return {
    automatic(id: string) {
      let armed = true, eligible = false;
      const update = () => { if (armed && eligible) active.add(id); else active.delete(id); panel.classList.toggle('media-following', active.size > 0); };
      return { update(value: boolean) { eligible=value; update(); }, veto() { armed=false; update(); }, rearm() { armed=true; update(); } };
    },
    owner(id: string) {
      return (following: boolean) => {
        if (following) active.add(id); else active.delete(id);
        panel.classList.toggle('media-following', active.size > 0);
      };
    },
  };
}
