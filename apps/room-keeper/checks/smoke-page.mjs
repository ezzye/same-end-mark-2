// Runs in the sandboxed page against a temporary profile and the native preload.
import * as auth from "/authority.mjs";

window.smokeProof = (async () => {
  const keeper = window.sameEndKeeper;
  const previous = localStorage.getItem("room");
  const asset = new TextEncoder().encode("restart fixture");
  const assetHash = await auth.pageContentHash(asset);
  const bytes = new TextEncoder().encode("a page on disk");
  let room = previous;
  if (!room) {
    const pair = await crypto.subtle.generateKey("Ed25519",false,["sign","verify"]);
    const source = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey))))
      .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
    room = await auth.pageRoomId(source);
    const entry = {id:"fixture",kind:"photo",hash:await auth.pageContentHash(bytes),kept:true,sessionId:"fixture",assets:[assetHash]};
    const page = await auth.signPageManifest({roomId:room,previousHash:null,revision:1,entries:[entry]},pair.privateKey);
    await keeper.putAsset(room,assetHash,asset);
    await keeper.commitPage(source,page,[{id:"fixture",bytes}]);
    localStorage.setItem("room",room);
  }
  const head = (await keeper.status()).rooms.find(h => h.roomId === room);
  const page = await keeper.readPage(room);
  const payload = await keeper.readPost(room,"fixture");
  const picture = await keeper.readAsset(room,assetHash);
  return {reopened:!!previous, pageVerified:await auth.verifyPageManifest(page,head.sourceKey,{revision:head.revision,hash:head.manifestHash}),
    contentVerified:await auth.pageContentHash(new Uint8Array(payload)) === page.entries[0].hash,
    assetVerified:await auth.pageContentHash(new Uint8Array(picture)) === assetHash};
})();
