/** Distinguish a selected fixture tone from a louder signal at another frequency. */
export function toneSpectrum(values:Float32Array,bin:number) {
  if(!Number.isInteger(bin)||bin<1||bin>=values.length-1)throw Error('Invalid FFT bin');
  const targetDb=Math.max(...values.slice(bin-1,bin+2));let competitorDb=-Infinity;
  for(let i=1;i<values.length;i++)if(Math.abs(i-bin)>4)competitorDb=Math.max(competitorDb,values[i]);
  return {targetDb,competitorDb,marginDb:targetDb-competitorDb,bin};
}
