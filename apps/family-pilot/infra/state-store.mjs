/** Optimistic multi-item storage shared by signaling and text-AI quotas. */
export function makeStateStore({db,table,GetItemCommand,TransactWriteItemsCommand,QueryCommand}){
 return {
  async get(key){const r=await db.send(new GetItemCommand({TableName:table,Key:{pk:{S:key}},ConsistentRead:true}));if(!r.Item)return null;return {version:Number(r.Item.version.N),data:JSON.parse(r.Item.data.S)}},
  async *listedRoomKeys(){
   let cursor;
   do {
    const page=await db.send(new QueryCommand({
     TableName:table,IndexName:'ListedRooms',KeyConditionExpression:'listedDirectory = :listed',
     ExpressionAttributeValues:{':listed':{S:'listed'}},ProjectionExpression:'pk',Limit:16,
     ...(cursor?{ExclusiveStartKey:cursor}:{})
    }));
    yield (page.Items??[]).map(item=>item.pk?.S);
    cursor=page.LastEvaluatedKey;
   } while(cursor&&Object.keys(cursor).length);
  },
  async transact(ops){
   try{await db.send(new TransactWriteItemsCommand({TransactItems:ops.map(op=>{
    const expression=op.expected===undefined?'attribute_not_exists(pk)':'#v = :v';
    const condition={ConditionExpression:expression,...(op.expected===undefined?{}:{ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':{N:String(op.expected)}}})};
    if(op.check)return {ConditionCheck:{TableName:table,Key:{pk:{S:op.key}},...condition}};
    if(op.remove)return {Delete:{TableName:table,Key:{pk:{S:op.key}},...condition}};
    return {Put:{TableName:table,Item:{pk:{S:op.key},version:{N:String((op.expected??0)+1)},data:{S:JSON.stringify(op.data)},...(op.durable===true?{}:{ttl:{N:String(Math.ceil(op.expiresAtMs/1000))}}),...(op.listedDirectory?{listedDirectory:{S:'listed'}}:{})},...condition}};
   })}));return true}catch(error){if(error.name==='TransactionCanceledException'||error.name==='ConditionalCheckFailedException')return false;throw error}
  }
 };
}
