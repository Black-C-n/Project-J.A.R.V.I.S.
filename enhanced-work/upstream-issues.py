import urllib.request,urllib.parse,json
base='https://api.github.com/'
def get(path):return json.load(urllib.request.urlopen(urllib.request.Request(base+path,headers={'User-Agent':'JARVIS-compat-audit'}),timeout=25))
for query in ['repo:NeteaseCloudMusicApiEnhanced/api-enhanced 分享','repo:NeteaseCloudMusicApiEnhanced/api-enhanced 250','repo:NeteaseCloudMusicApiEnhanced/api-enhanced 安全验证']:
 try:
  d=get('search/issues?q='+urllib.parse.quote(query));print('SEARCH',query,[(v['number'],v['title'],(v.get('body') or '')[:1200]) for v in d.get('items',[])][:12])
 except Exception as e:print(type(e).__name__)
try:
 d=get('repos/NeteaseCloudMusicApiEnhanced/api-enhanced/commits?path=module/share_resource.js&per_page=8');print('COMMITS',[(v['sha'][:10],v['commit']['message']) for v in d])
except Exception as e:print(type(e).__name__)
