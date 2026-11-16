// Intentional private API: scripts/patch-mediabunny.mjs pins this implementation and its dependencies.
import {avcCodecForFrameRate} from './avc-level';
import {buildVideoEncoderConfigs, Quality} from '../node_modules/mediabunny/dist/modules/src/encode.js';

export interface EncoderProfile {width:number; height:number; frameRate:number; bitrate:number; variableFrameTiming?:boolean}
const fields = ['codec','width','height','displayWidth','displayHeight','bitrate','bitrateMode','alpha','framerate','latencyMode','hardwareAcceleration','scalabilityMode','contentHint'] as const;

/** Mirrors the current live source's fixed-rate, square-pixel contain transform. */
export function programmeEncoderConfig(profile:EncoderProfile):VideoEncoderConfig {
  const {width,height,frameRate,bitrate}=profile;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||width%2||height%2||width>3840||height>2160||!Number.isFinite(frameRate)||frameRate<=0||frameRate>60||!Number.isSafeInteger(bitrate)||bitrate<=0) throw Error('Unsupported video encoder profile');
  const candidates=buildVideoEncoderConfigs({codec:'avc',width,height,squarePixelWidth:width,squarePixelHeight:height,framerate:profile.variableFrameTiming?undefined:frameRate,quality:new Quality({bitrate}),alpha:'discard',latencyMode:'realtime'});
  if(candidates.length!==1||candidates[0].quantizer!==null) throw Error('Unexpected pinned video encoder candidate');
  const config=candidates[0].config;
  if(config.width!==width||config.height!==height||config.displayWidth!==width||config.displayHeight!==height||config.bitrate!==bitrate||config.bitrateMode!=='variable'||config.alpha!=='discard'||config.framerate!==(profile.variableFrameTiming?undefined:frameRate)||config.latencyMode!=='realtime'||config.avc?.format!=='avc') throw Error('Invalid pinned video encoder candidate');
  return Object.freeze({...config,codec:avcCodecForFrameRate(config.codec,width,height,frameRate),avc:Object.freeze({...config.avc})});
}

/** Compare configured fields without treating optional browser-added defaults as a change. */
export function sameProgrammeConfig(expected:VideoEncoderConfig,actual:VideoEncoderConfig, allowAddedDefaults=false):boolean {
  return fields.every(key=>(allowAddedDefaults && expected[key]===undefined)||expected[key]===actual[key]) && expected.avc?.format===actual.avc?.format;
}
