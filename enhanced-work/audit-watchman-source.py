import urllib.request,re,json
url='https://acstatic-dun.126.net/tool.min.js'
try:
    src=urllib.request.urlopen(url,timeout=15).read().decode()
    print(json.dumps({'source':url,'bytes':len(src)}))
    for term in ['getToken','watchman','/v3/b','businessId','token','dt']:
        matches=list(re.finditer(re.escape(term),src))
        print(json.dumps({'term':term,'matches':len(matches),'contexts':[src[max(0,m.start()-100):m.end()+180] for m in matches[:3]]}))
except Exception as e:print(json.dumps({'error':type(e).__name__}))
