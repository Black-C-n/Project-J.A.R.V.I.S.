import sqlite3,json,subprocess,datetime,hashlib,os
from pathlib import Path
rid='round:ccbb3557-541d-4965-8f8e-107891c948db'
backup=Path('/var/backups/jarvis-delete-latest-round-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700)
subprocess.run(['systemctl','stop','cove-bridge'],check=True)
try:
 c=sqlite3.connect('/var/lib/cove-memory/memory.sqlite');c.row_factory=sqlite3.Row;c.execute('pragma foreign_keys=on')
 b=sqlite3.connect(str(backup/'memory.sqlite'));c.backup(b);assert b.execute('pragma integrity_check').fetchone()[0]=='ok';b.close();os.chmod(backup/'memory.sqlite',0o600)
 c.execute('begin immediate')
 r=c.execute('select * from exploration_rounds order by created_at desc limit 1').fetchone();assert r['round_id']==rid
 tables=[x[0] for x in c.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%'")]
 before={t:{x['__row_identity']:dict(x) for x in c.execute('select rowid as __row_identity,* from '+t)} for t in tables}
 tracks=[x[0] for x in c.execute('select track_key from round_tracks where round_id=?',(rid,))]
 sessions=[x[0] for x in c.execute('select observation_id from round_observations where round_id=?',(rid,))]
 assert not c.execute('select 1 from personality_sources where source_id in (select review_id from audio_reviews where round_id=?)',(rid,)).fetchone()
 counts={}
 def delete(t,where,p=()):counts[t]=counts.get(t,0)+c.execute('delete from '+t+' where '+where,p).rowcount
 delete('round_operation_audit','operation_id in (select operation_id from round_operations where round_id=?)',(rid,))
 for t in ['round_operations','audio_reviews','round_observations','round_tracks']:delete(t,'round_id=?',(rid,))
 delete('exploration_rounds','round_id=?',(rid,))
 for sid in sessions:
  if not c.execute('select 1 from round_observations where observation_id=?',(sid,)).fetchone():
   delete('memory_requests','request_key=?',('session:'+sid,));delete('listening_sessions','session_id=?',(sid,))
 delete('memory_requests','instr(response_json,?)>0 or request_key=?',(rid,r['request_key']))
 for key in tracks:
  # Preserve any song shared by older rounds, reviews, decisions or observations.
  if any(c.execute('select 1 from '+t+' where track_key=? limit 1',(key,)).fetchone() for t in ['round_tracks','audio_reviews','music_decisions','listening_sessions']):continue
  delete('tracks','track_key=? and imported_at_utc>=?',(key,r['created_at']))
 assert not c.execute('pragma foreign_key_check').fetchall()
 assert c.execute('pragma integrity_check').fetchone()[0]=='ok'
 # Every surviving row must remain byte-for-byte equal to its pre-deletion value.
 for t in tables:
  for x in c.execute('select rowid as __row_identity,* from '+t):assert before[t][x['__row_identity']]==dict(x),t
 assert not c.execute('select 1 from exploration_rounds where round_id=?',(rid,)).fetchone()
 c.commit();c.close()
 report={'round_id':rid,'created_at_utc':r['created_at'],'deleted':counts,'backup':str(backup),'survivingRowsUnchanged':True,'foreignKeys':'ok','integrity':'ok'}
 (backup/'result.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
except:
 if 'c' in locals():c.rollback();c.close()
 raise
finally:subprocess.run(['systemctl','start','cove-bridge'],check=True)

