import pathlib, subprocess, secrets, hashlib, os, shutil, time
root=pathlib.Path('/opt/jarvis-memory-dashboard')
stamp=time.strftime('%Y%m%d-%H%M%S')
backup=pathlib.Path('/root/jarvis-dashboard-backup-'+stamp)
backup.mkdir(mode=0o700)
config=pathlib.Path('/etc/nginx/sites-available/jarvis-dashboard')
if config.exists(): shutil.copy2(config,backup/'nginx.conf')
if root.exists(): shutil.copytree(root,backup/'app')
root.mkdir(exist_ok=True)
subprocess.run(['tar','-xzf','/tmp/jarvis-dashboard.tar.gz','-C',str(root)],check=True)
password=secrets.token_urlsafe(18)
env=pathlib.Path('/etc/jarvis-dashboard.env')
if not env.exists():
 env.write_text('DASHBOARD_SECRET='+secrets.token_hex(32)+'\nDASHBOARD_PASSWORD_HASH='+hashlib.sha256(password.encode()).hexdigest()+'\nMEMORY_DB=/var/lib/cove-memory/memory.sqlite\nCOOKIE_SECURE=1\n')
 env.chmod(0o600)
 pathlib.Path('/root/jarvis-dashboard-access.txt').write_text(password+'\n')
 pathlib.Path('/root/jarvis-dashboard-access.txt').chmod(0o600)
cert=pathlib.Path('/etc/nginx/jarvis-tls');cert.mkdir(exist_ok=True)
if not (cert/'key.pem').exists():
 subprocess.run(['openssl','req','-x509','-nodes','-newkey','rsa:2048','-days','365','-keyout',str(cert/'key.pem'),'-out',str(cert/'cert.pem'),'-subj','/CN=47.116.64.108','-addext','subjectAltName=IP:47.116.64.108'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 (cert/'key.pem').chmod(0o600)
unit='''[Unit]
Description=JARVIS read-only memory dashboard
After=network.target
[Service]
User=admin
Group=admin
WorkingDirectory=/opt/jarvis-memory-dashboard
EnvironmentFile=/etc/jarvis-dashboard.env
ExecStart=/usr/bin/python3 /opt/jarvis-memory-dashboard/server/app.py
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadOnlyPaths=/var/lib/cove-memory
PrivateTmp=true
[Install]
WantedBy=multi-user.target
'''
pathlib.Path('/etc/systemd/system/jarvis-dashboard.service').write_text(unit)
config.write_text('''server {
 listen 443 ssl;
 listen [::]:443 ssl;
 server_name 47.116.64.108;
 ssl_certificate /etc/nginx/jarvis-tls/cert.pem;
 ssl_certificate_key /etc/nginx/jarvis-tls/key.pem;
 ssl_protocols TLSv1.2 TLSv1.3;
 client_max_body_size 4k;
 add_header X-Content-Type-Options nosniff always;
 add_header X-Frame-Options DENY always;
 add_header Referrer-Policy no-referrer always;
 add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" always;
 location / {
  proxy_pass http://127.0.0.1:8790;
  proxy_set_header Host $http_host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-Proto https;
 }
}
''')
link=pathlib.Path('/etc/nginx/sites-enabled/jarvis-dashboard')
if not link.exists():link.symlink_to(config)
subprocess.run(['nginx','-t'],check=True)
subprocess.run(['systemctl','daemon-reload'],check=True)
subprocess.run(['systemctl','enable','--now','jarvis-dashboard'],check=True)
subprocess.run(['systemctl','restart','jarvis-dashboard'],check=True)
subprocess.run(['systemctl','reload','nginx'],check=True)
time.sleep(2)
import urllib.request,json,ssl,http.cookiejar
jar=http.cookiejar.CookieJar()
opener=urllib.request.build_opener(urllib.request.HTTPSHandler(context=ssl._create_unverified_context()),urllib.request.HTTPCookieProcessor(jar))
base='https://127.0.0.1'
assert opener.open(base).status==200
try:opener.open(base+'/api/overview');raise AssertionError('Unauthenticated API exposed')
except urllib.error.HTTPError as e:assert e.code==401
password=pathlib.Path('/root/jarvis-dashboard-access.txt').read_text().strip()
req=urllib.request.Request(base+'/api/login',data=json.dumps({'password':password}).encode(),headers={'Content-Type':'application/json'})
assert opener.open(req).status==200
for route in ['overview','tracks','timeline','personality','system','records?table=audio_reviews']:
 response=json.load(opener.open(base+'/api/'+route))
 print('PASS',route)
 if route=='system':assert response['read_only'] is True
print('DEPLOYED https://47.116.64.108')
print('ACCESS_PASSWORD',password)
print('BACKUP',backup)
