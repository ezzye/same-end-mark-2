/** Production hosts gather a passage; scripted fixture posts remain immediate. */
export function hostEditorGather(fixture:boolean, drama=false){
 if (fixture) return undefined;
 return drama ? {words:42,maxMs:25_000} : {words:110,maxMs:75_000};
}
