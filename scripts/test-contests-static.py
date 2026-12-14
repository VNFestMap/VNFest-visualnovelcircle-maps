"""Read-only checks against the isolated local preview, including redirects."""
from urllib.request import Request,urlopen
from pathlib import Path
import re,json

base='http://127.0.0.1:18091'
results=[]
for page in ['/admin/contests/index.html','/admin/contests/moe.html','/admin/contests/twelve.html','/contests/local-check/','/admin/club_manager.html?tab=vote_projects','/column/?tab=activity']:
 with urlopen(Request(base+page,headers={'If-Modified-Since':'Wed, 01 Jan 2031 00:00:00 GMT','If-None-Match':'*'}),timeout=10) as response:
  html=response.read().decode()
  assert response.status==200
  assert 'text/html' in response.headers['Content-Type']
  assert 'no-store' in response.headers['Cache-Control']
  item={'path':page,'status':response.status,'content_type':response.headers['Content-Type'],'cache_control':response.headers['Cache-Control']}
 for asset in re.findall(r'(?:src|href)="(/(?:contest-assets|admin/club-manager-assets|column/assets|js|css)/[^"?]+\.(?:js|css))(?:\?[^\"]*)?"',html):
  with urlopen(base+asset,timeout=10) as response:
   mime=response.headers['Content-Type']
   assert response.status==200
   assert ('javascript' in mime) if asset.endswith('.js') else ('text/css' in mime)
 results.append(item)
Path('.local/contest-acceptance/static-result.json').write_text(json.dumps({'status':'passed','entries':results},ensure_ascii=False,indent=2),encoding='utf-8')
print('PASS six entry HTML cache validators and referenced asset MIME')
