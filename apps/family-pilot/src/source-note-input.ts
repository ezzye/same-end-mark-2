import {validateSourceNote} from './clip-context-moments';

const help='Optional; up to 71 characters (some emoji count as two).';
const error='Shorten the source note to 71 characters or fewer (some emoji count as two), or clear it to continue without a note.';

/** Use the same validation as capture startup. */
export function sourceNoteError(value:string):string {
  try {
    validateSourceNote(value);
    return '';
  } catch {
    return error;
  }
}

export function bindSourceNote(input:HTMLInputElement,status:HTMLElement) {
  let acquired=false;
  function update() {
    const message=sourceNoteError(input.value);
    input.setCustomValidity?.(message);
    input.setAttribute?.('aria-invalid',String(!!message));
    status.textContent=message||help;
    return !message;
  }
  input.addEventListener('input',update);
  update();
  return {
    sourceChanged(hasSource:boolean) {
      if(hasSource){
        acquired=true;
      }else {
        if(acquired)input.value='';
        acquired=false;
        input.disabled=false;
        update();
      }
    },
    check() {
      if(update())return true;
      const details=input.closest('details');
      if(details)details.open=true;
      input.focus();
      return false;
    }
  };
}
