from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/writer.ts');s=p.read_text(encoding='utf-8-sig')
s=s.replace("delete_event:z.object", "event_visibility:z.object({eventId:id,privacy:z.union([z.literal(0),z.literal(1),z.literal(2),z.literal(6)]),...confirm}).strict(),\n delete_event:z.object")
s=s.replace("input.action==='delete_event'){", "['delete_event','event_visibility'].includes(input.action)){")
s=s.replace("route='/event/del';q={evId:p.eventId};", "route=input.action==='delete_event'?'/event/del':'/event/privacy';q={evId:p.eventId,privacy:p.privacy};")
s=s.replace("}else if(['comment','reply']", "}else if(input.action==='event_visibility'){const d=await this.client.call('/user/event',{uid,limit:100});const v=d.events?.find((e:Json)=>String(e.id)===p.eventId);verified=v?.privacySetting===p.privacy;}else if(['comment','reply']")
p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/register.ts');s=p.read_text(encoding='utf-8-sig').replace("'event visibility: no documented route',",'');p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/compact.ts');s=p.read_text(encoding='utf-8-sig').replace('id songId','privacySetting actId topicId id songId');p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/operations.ts');s=p.read_text(encoding='utf-8-sig');s+='''
add('explore','topics',{},'/hot/topic','hot',()=>({}),'offset');
add('account','listening_rank',{period:z.enum(['week','month']).default('month')},'/listen/data/song/play/rank','data.list|data',p=>({type:p.period}));
add('account','time_machine',{},'/vip/timemachine','data',()=>({}),'none',true);
''';p.write_text(s,encoding='utf-8')
