import sqlite3,json
c=sqlite3.connect('file:/var/lib/cove-memory/memory.sqlite?mode=ro',uri=True);c.row_factory=sqlite3.Row
r=c.execute('select * from exploration_rounds order by created_at desc limit 1').fetchone();rid=r['round_id']
for t in ['round_tracks','round_observations','audio_reviews','round_operations']:print(t,json.dumps([dict(x) for x in c.execute('select * from '+t+' where round_id=?',(rid,))]))
print('requests',json.dumps([dict(x) for x in c.execute('select * from memory_requests where instr(response_json,?)>0 or request_key=?',(rid,r['request_key']))]))
print('recent_decisions',json.dumps([dict(x) for x in c.execute('select * from music_decisions where created_at_utc>=?',(r['created_at'],))]))
print('recent_tasks',json.dumps([dict(x) for x in c.execute('select * from task_runs where created_at_utc>=?',(r['created_at'],))]))
print('personalities',json.dumps([dict(x) for x in c.execute('select * from personality_sources where source_id in (select review_id from audio_reviews where round_id=?)',(rid,))]))
