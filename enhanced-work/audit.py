import json,urllib.request,sqlite3,hashlib,subprocess
from pathlib import Path
p=Path('/var/backups/jarvis-enhanced-20261023');p.mkdir(mode=0o700,exist_ok=True)
for name in ['memory','playback-evidence']:
 c=sqlite3.connect('file:/var/lib/cove-memory/'+name+'.sqlite?mode=ro',uri=True); b=sqlite3.connect(str(p/(name+'.sqlite')));c.backup(b);print(name,b.execute('pragma integrity_check').fetchone());b.close();c.close()
u='http://127.0.0.1:8788/mcp'
b=json.dumps(dict(jsonrpc='2.0',id=1,method='tools/list',params={})).encode()
r=json.load(urllib.request.urlopen(urllib.request.Request(u,b,{'Content-Type':'application/json','Accept':'application/json, text/event-stream'})))
(p/'tools-before.json').write_text(json.dumps(r['result']['tools']))
print('tools',len(r['result']['tools']))
subprocess.run(['tar','-czf',str(p/'cove-code.tgz'),'-C','/home/admin/cove-resonance','src','dist','test','package.json'],check=True)
print('BACKUP_OK')
