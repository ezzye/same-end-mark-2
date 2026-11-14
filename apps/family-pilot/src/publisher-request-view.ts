type Request = {member:string; sourceKey:string; peerId:string};
type Options = {
  label: (request:Request)=>string;
  button: string;
  action: (request:Request)=>Promise<boolean>;
  success: string;
  status: (text:string)=>void;
  approve?: boolean;
};

/** Keep action nodes stable while the same member, key and peer session remain. */
export function createPublisherRequestView(box:HTMLElement, options:Options) {
  const rows = new Map<string,{row:HTMLElement; button:HTMLButtonElement; request:Request}>();
  const identity = (r:Request) => JSON.stringify([r.member,r.sourceKey,r.peerId]);

  function update(requests:readonly Request[]) {
    const wanted = new Set(requests.map(identity));
    for (const [key,entry] of rows) {
      if (!wanted.has(key)) { entry.row.remove(); rows.delete(key); }
    }
    for (const request of requests) {
      const key = identity(request);
      if (rows.has(key)) continue;
      const row = document.createElement('p');
      const button = document.createElement('button');
      row.textContent = options.label(request);
      button.type = 'button';
      button.textContent = options.button;
      if (options.approve) button.dataset.publisherApprove = request.member;
      const entry = {row,button,request};
      rows.set(key,entry);
      button.onclick = () => {
        if (button.disabled || rows.get(key)!==entry) return;
        button.disabled = true;
        void options.action(entry.request).then(confirmed => {
          if (confirmed) options.status(options.success);
        }, error => {
          if (rows.get(key)===entry) options.status(error instanceof Error ? error.message : 'Sharing permission change failed.');
        }).finally(() => {
          if (rows.get(key)===entry) button.disabled = false;
        });
      };
      row.append(button);
      box.append(row);
    }
  }
  return {update, clear(){ update([]); }};
}
