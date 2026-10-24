import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {writeSchemas} from '/home/admin/cove-resonance/dist/src/enhanced/writer.js';
const request='jarvis_textonly_20261023_2002_first';
const c=JSON.parse(readFileSync('/var/lib/cove-enhanced/writes.json','utf8')).claims[request];
const original=readFileSync('/tmp/jarvis-verify-textonly-record.py','utf8').match(/^text='([^']+)'/m)[1];
const variants=[['exact',original],['newlineAfterEmoji',original.replace('🌱','🌱\n')],['blankLineAfterEmoji',original.replace('🌱','🌱\n\n')],['spaceAfterEmoji',original.replace('🌱','🌱 ')]];
const matches=[];
for(const [format,text] of variants){const params=writeSchemas.publish.parse({kind:'text',text});const hash=createHash('sha256').update(JSON.stringify([c.uid,'publish',params])).digest('hex');if(hash===c.fingerprint)matches.push(format)}
console.log(JSON.stringify({requestId:request,matchingTextFormats:matches,status:c.result.status}));
