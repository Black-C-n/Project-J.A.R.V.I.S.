import sqlite3,json
c=sqlite3.connect('file:/var/lib/cove-memory/memory.sqlite?mode=ro',uri=True);c.row_factory=sqlite3.Row
print('ROUNDS',json.dumps([dict(r) for r in c.execute('select * from exploration_rounds order by created_at desc limit 3')]))
for r in c.execute("select name,sql from sqlite_master where type='table'"):print(r['name'],r['sql'])
