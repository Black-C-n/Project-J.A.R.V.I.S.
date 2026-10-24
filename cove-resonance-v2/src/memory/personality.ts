import { z } from 'zod';
import { MemoryStore } from './store.js';
import { id,text,parse,MemoryError } from './validation.js';
import { digest } from './rounds.js';

export const personalityInput=z.strictObject({
 request_id:id, expected_version:z.number().int().min(0), summary:text,
 preferences:z.array(text).max(12), aversions:z.array(text).max(12), curiosities:z.array(text).max(12),
 uncertain:z.array(text).max(12), contradictions:z.array(text).max(12),
 stability:z.enum(['TENTATIVE','EVOLVING']),
 sources:z.array(z.strictObject({review_id:id,hash:z.string().regex(/^[a-f0-9]{64}$/)})).min(1).max(30),
});
export class Personality {
 constructor(readonly s:MemoryStore){}
 get(version?:number){
  const row=version===undefined?this.s.get("SELECT * FROM personality_snapshots WHERE status='ACTIVE'"):this.s.get('SELECT * FROM personality_snapshots WHERE version=?',version);
  return {personality:row??null,details:row?this.s.get('SELECT payload FROM personality_details WHERE snapshot_id=?',row.snapshot_id)??null:null};
 }
 inputs(after=0){
  const rows=this.s.all(`SELECT a.rowid cursor,a.review_id,a.track_key,a.evidence_type,a.complete,a.version_match,a.decision,a.payload,a.input_hash
   FROM audio_reviews a WHERE a.rowid>? AND NOT EXISTS(SELECT 1 FROM personality_sources p WHERE p.source_id=a.review_id)
   ORDER BY a.rowid LIMIT 5`,after);
  return {inputs:rows,next_cursor:rows.at(-1)?.cursor??after,notice:'Only complete, version-matched DIRECT_AUDIO may inform auditory personality. Old EVALUATE reasons remain TEXT_ONLY.'};
 }
 update(input:unknown){
  const v=parse(personalityInput,input),s=this.s;
  return s.transaction(()=>{
   const req='personality:'+v.request_id, h=digest(v),old=s.get('SELECT * FROM memory_requests WHERE request_key=?',req);
   if(old){if(old.input_hash!==h)throw new MemoryError('IDEMPOTENCY_CONFLICT');return JSON.parse(old.response_json);}
   const current=this.get().personality;
   if((current?.version??0)!==v.expected_version)throw new MemoryError('VERSION_CONFLICT');
   if(new Set(v.sources.map(x=>x.review_id)).size!==v.sources.length)throw new MemoryError('DUPLICATE_SOURCE');
   const tracks=new Set<string>();
   for(const source of v.sources){
    const r=s.get('SELECT * FROM audio_reviews WHERE review_id=?',source.review_id);
    if(!r || r.input_hash!==source.hash)throw new MemoryError('SOURCE_MISMATCH');
    if(r.evidence_type!=='DIRECT_AUDIO'||!r.complete||!r.version_match)throw new MemoryError('AUDITORY_SOURCE_REQUIRED');
    if(s.get('SELECT 1 FROM personality_sources WHERE source_id=?',source.review_id))throw new MemoryError('SOURCE_ALREADY_PROCESSED');
    tracks.add(r.track_key);
   }
   if(tracks.size<2 && v.stability!=='TENTATIVE')throw new MemoryError('SINGLE_TRACK_IS_TENTATIVE');
   const version=v.expected_version+1,snapshot='personality:'+version;
   if(current)s.run("UPDATE personality_snapshots SET status='RETIRED' WHERE snapshot_id=?",current.snapshot_id);
   s.run("INSERT INTO personality_snapshots VALUES(?,?,?,?,?,'ACTIVE')",snapshot,version,v.summary,JSON.stringify({parent:current?.snapshot_id??null,sources:v.sources}),new Date().toISOString());
   s.run('INSERT INTO personality_details VALUES(?,?)',snapshot,JSON.stringify(v));
   for(const source of v.sources)s.run('INSERT INTO personality_sources VALUES(?,?,?)',snapshot,source.review_id,source.hash);
   const result={version,snapshot_id:snapshot};
   s.run('INSERT INTO memory_requests VALUES(?,?,?,?)',req,h,JSON.stringify(result),new Date().toISOString());
   return result;
  });
 }
}
