import {z} from 'zod';
import {MemoryStore} from './store.js';
import {id,text,parse,MemoryError} from './validation.js';
import {digest} from './rounds.js';
export const textSummaryInput=z.strictObject({request_id:id,expected_version:z.number().int().min(0),summary:text,
 sources:z.array(z.strictObject({decision_id:id,hash:z.string().regex(/^[a-f0-9]{64}$/)})).min(1).max(30)});
export class TextArchive {
 constructor(readonly s:MemoryStore){}
 source(id:string){return this.s.get("SELECT decision_id,track_key,reason,created_at_utc FROM music_decisions WHERE decision_id=? AND action_type='EVALUATE' AND reason IS NOT NULL",id);}
 inputs(after=0){
  const rows=this.s.all(`SELECT rowid cursor,decision_id FROM music_decisions d WHERE rowid>? AND action_type='EVALUATE' AND reason IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM text_summary_sources a WHERE a.decision_id=d.decision_id) ORDER BY rowid LIMIT 5`,after);
  return {inputs:rows.map(r=>{const source=this.source(r.decision_id);return {cursor:r.cursor,decision_id:r.decision_id,source,hash:digest(source),evidence_type:'TEXT_ONLY'};}),next_cursor:rows.at(-1)?.cursor??after,
   current:this.s.get('SELECT * FROM text_summary_versions ORDER BY version DESC LIMIT 1')??null,notice:'Text archive only. Never auditory preference or personality evidence.'};
 }
 save(input:unknown){
  const v=parse(textSummaryInput,input),s=this.s;
  return s.transaction(()=>{
   const hash=digest(v),existing=s.get('SELECT * FROM text_summary_versions WHERE request_id=?',v.request_id);
   if(existing){if(existing.input_hash!==hash)throw new MemoryError('IDEMPOTENCY_CONFLICT');return {version:existing.version};}
   const version=Number(s.get('SELECT max(version) v FROM text_summary_versions')!.v??0);
   if(version!==v.expected_version)throw new MemoryError('VERSION_CONFLICT');
   if(new Set(v.sources.map(x=>x.decision_id)).size!==v.sources.length)throw new MemoryError('DUPLICATE_SOURCE');
   for(const x of v.sources){const src=this.source(x.decision_id);if(!src||digest(src)!==x.hash)throw new MemoryError('SOURCE_MISMATCH');
    if(s.get('SELECT 1 FROM text_summary_sources WHERE decision_id=?',x.decision_id))throw new MemoryError('SOURCE_ALREADY_PROCESSED');}
   s.run('INSERT INTO text_summary_versions VALUES(?,?,?,?,?)',version+1,v.request_id,v.summary,hash,new Date().toISOString());
   for(const x of v.sources)s.run('INSERT INTO text_summary_sources VALUES(?,?,?)',x.decision_id,version+1,x.hash);
   return {version:version+1,evidence_type:'TEXT_ONLY',original_records_retained:true};
  });
 }
}
