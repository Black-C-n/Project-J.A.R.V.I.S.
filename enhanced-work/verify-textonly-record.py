import hashlib,json
from pathlib import Path
request='jarvis_textonly_20261023_2002_first'
text='这里是栗游。🌱想给这个小小的音乐角落留句话：愿意听陌生的声音，也愿意慢慢改变自己的喜好。下一次相遇，交给好奇心。'
c=json.loads(Path('/var/lib/cove-enhanced/writes.json').read_text())['claims'][request]
payload=[c['uid'],'publish',{'kind':'text','text':text}]
fingerprint=hashlib.sha256(json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
print(json.dumps({'requestId':request,'exactTextOnlyFingerprintMatches':fingerprint==c['fingerprint'],'characters':len(text),'hasVerificationRef':bool(c['result'].get('verificationRef'))}))
