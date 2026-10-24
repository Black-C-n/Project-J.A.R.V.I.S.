import json,urllib.request,urllib.error,subprocess,base64,os,time
from pathlib import Path
folder=Path('/var/lib/cove-enhanced/isolated-login-20261023');folder.mkdir(mode=0o700,exist_ok=True)
pid=subprocess.check_output(['systemctl','show','cove-enhanced','-p','MainPID','--value'],text=True).strip()
keyfile=Path('/proc/'+pid+'/root/tmp/xeapi_public_key');device=json.loads(keyfile.read_text()).get('deviceId')
assert device,'device context unavailable'
context='deviceId='+device

def call(route,p):
 req=urllib.request.Request('http://127.0.0.1:3001'+route+'?timestamp='+str(time.time_ns()),json.dumps(p).encode(),{'Content-Type':'application/json'})
 try:r=urllib.request.urlopen(req,timeout=20)
 except urllib.error.HTTPError as e:r=e
 return json.load(r)
d=call('/login/qr/key',{'cookie':context});assert d.get('code')==200,d.get('code')
key=d['data']['unikey'];assert isinstance(key,str) and key
qr=call('/login/qr/create',{'key':key,'qrimg':True,'cookie':context})
img=qr['data']['qrimg'];assert img.startswith('data:image/png;base64,')
(folder/'qr.png').write_bytes(base64.b64decode(img.split(',',1)[1]));os.chmod(folder/'qr.png',0o600)
(folder/'pending.json').write_text(json.dumps({'key':key,'cookieContext':context,'createdAt':time.time(),'expectedUid':'8981623425'}));os.chmod(folder/'pending.json',0o600)
print(json.dumps({'qrReady':True,'path':str(folder/'qr.png'),'scope':'Enhanced only','legacyLoginChanged':False,'publicWrites':0}))
