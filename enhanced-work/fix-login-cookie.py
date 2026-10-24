from pathlib import Path
p=Path('enhanced-work/isolated-login-check.py');s=p.read_text(encoding='utf-8-sig');s=s.replace("jar=http.cookies.SimpleCookie();jar.load(cookie)","(folder/'qr-cookie-response.txt').write_text(cookie);os.chmod(folder/'qr-cookie-response.txt',0o600)\n parts={}\n for entry in cookie.split(';'):\n  if '=' not in entry:continue\n  key,value=entry.strip().split('=',1)\n  if key.lower() not in ['domain','path','expires','max-age','samesite','priority'] and key:parts[key]=value\n assert parts.get('MUSIC_U'),'LOGIN_COOKIE_MISSING'")
s=s.replace("result='; '.join(k+'='+v.value for k,v in jar.items())", "result='; '.join(k+'='+v for k,v in parts.items())")
s=s.replace("identity.get('profile',{}).get('userId','')", "(identity.get('profile') or {}).get('userId','')")
p.write_text(s,encoding='utf-8')
