/** Production hosts gather a passage; scripted fixture posts remain immediate. */
export function hostEditorGather(fixture:boolean){
 return fixture?undefined:{words:110,maxMs:75000};
}
