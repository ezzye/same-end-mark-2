// ITU-T H.264 (08/2024), Table A-1, MaxMBPS (level 1b excluded):
// https://www.itu.int/rec/dologin_pub.asp?id=T-REC-H.264-202408-I%21%21PDF-E&lang=e&type=items
// Chromium's H.264 parser lists 11800 for level 1.3; Table A-1 specifies 11880.
// This only raises the pinned builder's level for macroblock processing rate.
// The builder remains responsible for its profile, frame-size and bitrate floor.
const LEVELS: ReadonlyArray<readonly [number, number]> = [
  [10,1485], [11,3000], [12,6000], [13,11880], [20,11880],
  [21,19800], [22,20250], [30,40500], [31,108000], [32,216000],
  [40,245760], [41,245760], [42,522240], [50,589824], [51,983040],
  [52,2073600], [60,4177920], [61,8355840], [62,16711680]
];

export function avcCodecForFrameRate(codec:string,width:number,height:number,frameRate:number):string {
  const match = /^avc1\.([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(codec);
  if (!match || !((match[1].toLowerCase()==='64' && match[2]==='00') ||
                  (match[1].toLowerCase()==='42' && match[2]==='40'))) {
    throw Error('Unsupported AVC profile or constraints');
  }
  const floor = parseInt(match[3],16);
  const floorIndex = LEVELS.findIndex(([level])=>level===floor);
  if (floorIndex<0 || !Number.isSafeInteger(width) || width<=0 ||
      !Number.isSafeInteger(height) || height<=0 || !Number.isFinite(frameRate) || frameRate<=0) {
    throw Error('Unsupported AVC level or frame rate');
  }
  const macroblocksPerSecond = Math.ceil(width/16)*Math.ceil(height/16)*frameRate;
  if (!Number.isFinite(macroblocksPerSecond)) throw Error('Unsupported AVC macroblock rate');
  const selected = LEVELS.slice(floorIndex).find(([,max])=>macroblocksPerSecond<=max);
  if (!selected) throw Error('Unsupported AVC macroblock rate');
  return `${codec.slice(0,-2)}${selected[0].toString(16).padStart(2,'0')}`;
}
