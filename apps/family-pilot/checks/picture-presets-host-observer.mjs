// Serializable Playwright init function; no module closures.
export function installPresetHostProbe({pictureOnly: pictureOnly2}) {
    const log = window.presetProbe = { videos: [], audios: [], audioContexts: 0, audioConstructs: 0, overflow: 0, heads: [], capture: null, messages: [] };
    const videoIds = /* @__PURE__ */ new WeakMap(), audioIds = /* @__PURE__ */ new WeakMap();
    const add = (kind, encoder, config) => {
      const list = kind === "video" ? log.videos : log.audios, map = kind === "video" ? videoIds : audioIds;
      let item = map.get(encoder);
      if (!item) {
        if (list.length >= 64) {
          log.overflow++;
          return;
        }
        item = { configs: [], encodes: 0 };
        map.set(encoder, item);
        list.push(item);
      }
      if (item.configs.length >= 16) {
        log.overflow++;
        return;
      }
      item.configs.push(kind === "video" ? { codec: config.codec, width: config.width, height: config.height, framerate: config.framerate, bitrate: config.bitrate } : { codec: config.codec, sampleRate: config.sampleRate, numberOfChannels: config.numberOfChannels, bitrate: config.bitrate });
    };
    const wrap = (ctor, kind) => {
      if (!ctor) return;
      const configure = ctor.prototype.configure, encode = ctor.prototype.encode;
      ctor.prototype.configure = function(c) {
        add(kind, this, c);
        return configure.call(this, c);
      };
      ctor.prototype.encode = function(...args) {
        const item = (kind === "video" ? videoIds : audioIds).get(this);
        if (item) {
          if (item.encodes >= 1e6) log.overflow++;
          else item.encodes++;
        }
        return encode.apply(this, args);
      };
    };
    wrap(VideoEncoder, "video");
    // Capture only the first output's public metadata, never encoded payload.
    // Preserve the original callback receiver, arguments, return and exceptions.
    const NativeVideoEncoder = globalThis.VideoEncoder;
    globalThis.VideoEncoder = new Proxy(NativeVideoEncoder, {
      construct(target, args, newTarget) {
        const options = args[0];
        if (!options || typeof options.output !== 'function') return Reflect.construct(target, args, newTarget);
        const original = options.output;
        let encoder;
        const wrapped = {...options, output(...values) {
          const item = videoIds.get(encoder);
          if (item && !item.firstOutput) {
            try {
              const [chunk, metadata] = values, decoder = metadata?.decoderConfig;
              const value = decoder?.description;
              let description = null;
              if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
                const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
                description = {length:bytes.byteLength, header:Array.from(bytes.slice(0,8))};
              }
              item.firstOutput = {type:chunk?.type, byteLength:chunk?.byteLength,
                decoder:decoder ? {codec:decoder.codec,codedWidth:decoder.codedWidth,codedHeight:decoder.codedHeight,
                  displayAspectWidth:decoder.displayAspectWidth,displayAspectHeight:decoder.displayAspectHeight,description} : null};
            } catch { item.firstOutput = {metadataUnavailable:true}; }
          }
          return Reflect.apply(original,this,values);
        }};
        encoder = Reflect.construct(target,[wrapped,...args.slice(1)],newTarget);
        return encoder;
      }
    });
    if (globalThis.AudioEncoder) wrap(AudioEncoder, "audio");
    const clean = value => String(value ?? '').replace(/https?:\/\/\S+/g,'[url]').replace(/[A-Za-z0-9_-]{43,}/g,'[redacted]').slice(0,500);
    const record = (target,kind,text) => {
      if (log.messages.length >= 256) { log.overflow++; return; }
      log.messages.push({at:performance.now(),target,kind,text:clean(text)});
    };
    document.addEventListener('DOMContentLoaded',()=>{
      for(const target of ['message','publisher-state']) {
        const element=document.getElementById(target);
        if(!element){record(target,'missing','');continue;}
        record(target,'initial',element.textContent);
        new MutationObserver(records=>{for(const mutation of records){
          if(mutation.type==='characterData')record(target,'old',mutation.oldValue);
          for(const node of mutation.removedNodes)record(target,'removed',node.textContent);
          for(const node of mutation.addedNodes)record(target,'added',node.textContent);
          record(target,'current',element.textContent);
        }}).observe(element,{subtree:true,childList:true,characterData:true,characterDataOldValue:true});
      }
    },{once:true});
    if (pictureOnly2) {
      const A = globalThis.AudioEncoder, C = globalThis.AudioContext;
      if (A) globalThis.AudioEncoder = new Proxy(A, { construct() {
        log.audioConstructs++;
        throw Error("picture-only AudioEncoder construction");
      } });
      if (C) globalThis.AudioContext = new Proxy(C, { construct() {
        log.audioContexts++;
        throw Error("picture-only AudioContext construction");
      } });
    }
    const native = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      const stream = await native(pictureOnly2 ? { ...options, audio: false } : options);
      log.capture = stream;
      return stream;
    };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function(data) {
      try {
        const m = JSON.parse(data);
        if (m.type === "head") {
          if (log.heads.length >= 512) log.overflow++;
          else {
            const h = m.head;
            if (h.version === "semk2-pilot/2") log.heads.push({ version: h.version, signed: !!h.signature, audioMap: h.tracks.audio.map, videoMap: h.tracks.muxed.map, audioState: h.tracks.audio.state, videoState: h.tracks.muxed.state, audioSeq: h.tracks.audio.media.at(-1)?.sequence ?? 0, videoSeq: h.tracks.muxed.media.at(-1)?.sequence ?? 0, mime: h.tracks.muxed.mime });
            else log.heads.push({ version: h.version, signed: !!h.signature, ended: h.ended, seq: h.objects?.at(-1)?.sequence ?? 0, mime: h.objects?.find((x) => x.kind === "init")?.mime });
          }
        }
      } catch {
      }
      return send.call(this, data);
    };
}
