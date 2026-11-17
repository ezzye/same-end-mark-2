const ask = 'Ask the room owner to approve your screen sharing.';
const ready = 'You can now share your screen.';
const sent = 'Sharing requested. Waiting for approval.';

type Control = {request: () => Promise<void>; isCurrent: () => boolean};
type State = {control?: Control; viewer: boolean; authorized: boolean; active: boolean};

// Request messages may be replaced when permission changes. Capture messages
// belong to the capture flow and remain visible until that flow changes them.
export function createPublisherStatus(read: () => string, write: (text: string) => void) {
 let state: State = {viewer: false, authorized: false, active: false};
 let ownedMessage = ask;
 let contextRevision = 0;
 let permissionRevision = 0;
 let pendingRequest: object | undefined;

 function setMessage(text: string) {
  ownedMessage = text;
  write(text);
 }
 function update(next: State) {
  const contextChanged = next.control !== state.control || next.viewer !== state.viewer;
  const permissionChanged = next.authorized !== state.authorized;
  state = next;
  if (permissionChanged) permissionRevision++;
  if (contextChanged) {
   contextRevision++;
   pendingRequest = undefined;
   if (!next.active) setMessage(next.viewer ? (next.authorized ? ready : ask) : '');
  } else if (permissionChanged && !next.active && read() === ownedMessage) {
   setMessage(next.authorized ? ready : ask);
  }
 }
 async function request() {
  const control = state.control;
  if (!control || !state.viewer || state.active || pendingRequest) return;
  const requestContext = contextRevision;
  const requestPermission = permissionRevision;
  const attempt = {};
  pendingRequest = attempt;
  setMessage('Sending sharing request…');
  const isCurrent = () => requestContext === contextRevision && requestPermission === permissionRevision &&
   control === state.control && control.isCurrent() && state.viewer && !state.active;
  try {
   await control.request();
   if (isCurrent() && read() === ownedMessage) setMessage(sent);
  } catch (error) {
   if (isCurrent() && !state.authorized && read() === ownedMessage) {
    setMessage(error instanceof Error ? error.message : 'Request failed.');
   }
  } finally {
   if (pendingRequest === attempt) pendingRequest = undefined;
  }
 }
 return {update, request};
}
