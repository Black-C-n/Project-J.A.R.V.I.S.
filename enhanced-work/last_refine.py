from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/register.ts');s=p.read_text(encoding='utf-8-sig').replace("import { configInt, toolResult, responseBytes }", "import { configInt, toolResult, responseBytes }")
s=s.replace("try{return toolResult(await f());}", "try{const data=await f();if(responseBytes(data)>configInt('ENHANCED_MAX_BYTES',6000,1024,16384))return toolResult({status:'LIMIT',reason:'RESPONSE_BUDGET_REACHED_REQUEST_SMALLER_PAGE_OR_DETAIL'});return toolResult(data);}")
s=s.replace("Default excerpts; detail=true for text.","Default excerpts; detail=true and textOffset/textLimit for complete comment chunks.")
p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/operations.ts');s=p.read_text(encoding='utf-8-sig').replace("// Keys must be unique within a group; duplicate simple names are stored by qualified key below.","// Qualified keys keep group-specific names such as mine independent.")
s+='''
add('explore','album_info',album,'/album','album',p=>({id:p.albumId}),'none');
add('explore','album_description',album,'/album','album.description',p=>({id:p.albumId}),'none',true);
add('explore','followed_releases',{},'/artist/new/song/mv/list/v2','data.newWorks|data.list|data.items',()=>({}),'time');
''';p.write_text(s,encoding='utf-8')
