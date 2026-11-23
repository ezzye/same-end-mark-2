// Runs in the sandboxed page against a temporary profile and the native preload.
import * as auth from "/authority.mjs";

window.smokeProof = (async () => {
  const keeper = window.sameEndKeeper;
  const visit = Number(localStorage.getItem("fixture-visit") || 0)+1;
  localStorage.setItem("fixture-visit",String(visit));
  const asset = new TextEncoder().encode("restart fixture");
  const assetHash = await auth.pageContentHash(asset);
  const bytes = new TextEncoder().encode("a page on disk");
  const writeRoom = async () => {
    const pair = await crypto.subtle.generateKey("Ed25519",false,["sign","verify"]);
    const source = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey))))
      .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
    const room = await auth.pageRoomId(source);
    const entry = {id:"fixture",kind:"photo",hash:await auth.pageContentHash(bytes),kept:true,sessionId:"fixture",assets:[assetHash]};
    const page = await auth.signPageManifest({roomId:room,previousHash:null,revision:1,entries:[entry]},pair.privateKey);
    await keeper.putAsset(room,assetHash,asset);
    await keeper.commitPage(source,page,[{id:"fixture",bytes}]);
    return room;
  };
  const verifyRoom = async room => {
    const head = (await keeper.status()).rooms.find(h => h.roomId === room);
    const page = await keeper.readPage(room);
    const payload = await keeper.readPost(room,"fixture");
    const picture = await keeper.readAsset(room,assetHash);
    return {
      pageVerified:await auth.verifyPageManifest(page,head.sourceKey,{revision:head.revision,hash:head.manifestHash}),
      contentVerified:await auth.pageContentHash(new Uint8Array(payload)) === page.entries[0].hash,
      assetVerified:await auth.pageContentHash(new Uint8Array(picture)) === assetHash,
    };
  };
  if (visit === 1) {
    localStorage.setItem("room",await writeRoom());
    localStorage.setItem("sibling",await writeRoom());
  }
  const room = localStorage.getItem("room");
  if (visit === 3) {
    const status = await keeper.status();
    const absent = !status.rooms.some(head=>head.roomId===room) &&
      await keeper.readPage(room) === null && await keeper.readPost(room,"fixture") === null &&
      await keeper.readAsset(room,assetHash) === null;
    return {purgePersisted:absent, ...await verifyRoom(localStorage.getItem("sibling"))};
  }
  const proof = await verifyRoom(room);
  if (visit === 2) await keeper.purgeRoom(room);
  return {reopened:visit===2,...proof};
})();
