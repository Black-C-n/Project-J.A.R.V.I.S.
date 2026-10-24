from pathlib import Path
import subprocess,datetime,json,urllib.request,time
p=Path('/etc/systemd/system/cove-bridge.service.d/40-enhanced.conf')
s=p.read_text();assert 'Environment=ENHANCED_ENABLED=true' in s
b=Path('/var/backups/jarvis-community-enable-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'));b.mkdir(mode=0o700);(b/'40-enhanced.conf').write_text(s)
assert s.count('Environment=ENHANCED_WRITES_ENABLED=')==1
s=s.replace('Environment=ENHANCED_WRITES_ENABLED=false','Environment=ENHANCED_WRITES_ENABLED=true');p.write_text(s)
try:
 subprocess.run(['systemctl','daemon-reload'],check=True);subprocess.run(['systemctl','restart','cove-bridge'],check=True)
 for i in range(30):
  try:
   body=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':'netease_enhanced_catalog','arguments':{}}}).encode()
   req=urllib.request.Request('http://127.0.0.1:8788/mcp',body,{'Content-Type':'application/json','Accept':'application/json, text/event-stream'})
   r=json.load(urllib.request.urlopen(req,timeout=5));data=json.loads(r['result']['content'][0]['text']);assert data['writesEnabled'] is True;break
  except Exception:time.sleep(1)
 else:raise RuntimeError('enable verification failed')
 print(json.dumps({'writesEnabled':True,'backup':str(b),'verification':'catalog read only','realSocialWritesTested':False}))
 print(subprocess.check_output(['systemctl','is-active','cove-bridge','cove-enhanced','cove-gateway'],text=True))
except:
 p.write_text((b/'40-enhanced.conf').read_text());subprocess.run(['systemctl','daemon-reload'],check=True);subprocess.run(['systemctl','restart','cove-bridge'],check=True);raise
