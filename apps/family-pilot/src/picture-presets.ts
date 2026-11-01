// Closed, per-cast encoder policy. Capture audio settings are independent of picture size.
export type PicturePreset = Readonly<{width:number;height:number;frameRate:number;videoBitrate:number;audioBitrate:number}>;
export function picturePreset(value:string|undefined):PicturePreset {
 switch(value){
  case undefined: case 'standard': return Object.freeze({width:1280,height:720,frameRate:30,videoBitrate:1800000,audioBitrate:96000});
  case 'less-data': return Object.freeze({width:640,height:360,frameRate:30,videoBitrate:700000,audioBitrate:96000});
  default: throw Error('Choose a valid picture setting before starting the cast.');
 }
}
