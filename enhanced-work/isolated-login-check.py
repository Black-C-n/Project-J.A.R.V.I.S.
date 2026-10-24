import json,urllib.request,urllib.error,time,os,http.cookies
from pathlib import Path
folder=Path('/var/lib/cove-enhanced/isolated-login-20261023');pending=json.loads((folder/'pending.json').read_text())
def call(route,p):
 req=urllib.request.Request('http://127.0.0.1:3001'+route+'?timestamp='+str(time.time_ns()),json.dumps(p).encode(),{'Content-Type':'application/json'})
 try:r=urllib.request.urlopen(req,timeout=20)
 except urllib.error.HTTPError as e:r=e
 return json.load(r)
d=call('/login/qr/check',{'key':pending['key'],'cookie':pending['cookieContext'],'noCookie':True});code=d.get('code');print(json.dumps({'qrStatus':code}),flush=True)
if code==803:
 cookie=d.get('cookie','');assert 'MUSIC_U=' in cookie
 (folder/'qr-cookie-response.txt').write_text(cookie);os.chmod(folder/'qr-cookie-response.txt',0o600)
 parts={}
 for entry in cookie.split(';'):
  if '=' not in entry:continue
  key,value=entry.strip().split('=',1)
  if key.lower() not in ['domain','path','expires','max-age','samesite','priority'] and key:parts[key]=value
 assert parts.get('MUSIC_U'),'LOGIN_COOKIE_MISSING'
 # Keep cookie names/values; discard Set-Cookie attributes.
 result='; '.join(k+'='+v for k,v in parts.items())+'; '+pending['cookieContext']
 identity=call('/user/account',{'cookie':result});uid=str((identity.get('profile') or {}).get('userId',''));assert uid,'NEW_SESSION_IDENTITY_NOT_YET_AVAILABLE'
 assert uid==pending['expectedUid'],'WRONG_ACCOUNT_NOT_SAVED'
 (folder/'authenticated-cookie.txt').write_text(result);os.chmod(folder/'authenticated-cookie.txt',0o600)
 print(json.dumps({'identityVerified':True,'userId':uid,'isolatedSessionSaved':True,'legacyLoginChanged':False,'publicWrites':0}))

