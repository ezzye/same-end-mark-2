/** The same floor gates live recognition and quiet prefix separation. */
export function speechWindowSilent(pcm:Float32Array):boolean {
  let energy=0;
  for (const value of pcm) energy+=value*value;
  return Math.sqrt(energy/pcm.length)<0.002;
}
