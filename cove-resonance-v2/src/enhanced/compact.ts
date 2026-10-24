import type { Json } from './client.js';

// Only public music/profile fields may cross the MCP boundary. Never copy raw objects.
const fields = new Set(('notice pushMsg songName albumName startTime endTime dayTime weekStartTime weekEndTime listenTimeBlock listenTimeDistributionBlock topSongBlock topArtistBlock topStyleBlock topAgeBlock topLanguageBlock topEmotionBlock durationBlock totalDuration totalCount contentOffset nextContentOffset childrenTags enName privacySetting actId topicId id songId commentId parentCommentId threadId resourceId userId eventId nickname name title content text msg description briefDesc introduction signature type time timestamp eventTime showTime publishTime duration dt liked likedCount replyCount beRepliedCount commentCount shareCount playCount trackCount followed followeds follows level listenSongs songCount albumSize mvSize size total count more hasMore cursor lasttime lastTime timeStamp reason recommendReason date year score tagId tagName tags label value key url coverUrl picUrl avatarUrl coverImgUrl creator user artist artists ar album al song songs playlist resource data list items blocks creatives resources uiElement mainTitle subTitle textElements actionText beReplied parentComment event info json hotSongs hotAlbums dailySongs allData weekData dataList totalCount totalDuration listenTime listenCount styleName userName resourceName').split(' '));
const ids = /^(id|.*Id|.*Ids|threadId)$/;
export function compact(value: any, textLimit = 120, depth = 0): any {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return Array.from(value).slice(0, textLimit).join('');
  if (depth > 7) return undefined;
  if (Array.isArray(value)) return value.slice(0, 5).map(v => compact(v, textLimit, depth + 1));
  if (!value || typeof value !== 'object') return undefined;
  const out: Json = {};
  for (const [key, val] of Object.entries(value)) {
    if (!fields.has(key) || val === undefined || val === null) continue;
    if ((key === 'json' || key === 'notice') && typeof val === 'string') { try { out.resource = compact(JSON.parse(val), textLimit, depth + 1); } catch {} continue; }
    if (ids.test(key) && (typeof val === 'number' || typeof val === 'string')) { out[key] = String(val); continue; }
    const result = compact(val, textLimit, depth + 1);
    if (result !== undefined) out[key] = result;
    if (typeof val === 'string' && Array.from(val).length > textLimit) out[key + 'Truncated'] = true;
    if (Array.isArray(val) && val.length > 5) out[key + 'Omitted'] = val.length - 5;
  }
  return out;
}
export function toolResult(data: Json) { return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] }; }
export function responseBytes(data: Json): number { return Buffer.byteLength(JSON.stringify(toolResult(data))); }
export function configInt(name: string, fallback: number, min: number, max: number): number {
  const n = Number(process.env[name] ?? fallback);
  return Number.isInteger(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
