import { ref, onBeforeUnmount } from 'vue'
export const signedIn = ref(false)
export async function api(path, options = {}) {
  const response = await fetch(`/api/${path}`, { credentials: 'same-origin', ...options })
  const data = await response.json()
  if (response.status === 401) signedIn.value = false
  if (!response.ok) throw new Error(data.error || '请求失败，请重试')
  return data
}
export function useResource() {
  const data = ref(null), loading = ref(false), error = ref('')
  let controller
  async function load(path) {
    controller?.abort()
    const current = new AbortController(); controller = current
    loading.value = true; error.value = ''
    try { data.value = await api(path, { signal: current.signal }) }
    catch (e) { if (e.name !== 'AbortError') error.value = e.message }
    finally { if (controller === current) loading.value = false }
  }
  onBeforeUnmount(() => controller?.abort())
  return { data, loading, error, load }
}
export function date(value) {
  if (!value) return '未记录'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}
export function artists(value) {
  try { return JSON.parse(value).map(a => typeof a === 'string' ? a : a.name || a.artist || '未知歌手').join(' / ') || '未知歌手' }
  catch { return value || '未知歌手' }
}
export const labels = { observation: '播放观察', decision: '操作决策', task: '探索任务', round: '探索轮次', review: '音频评价', operation: '轮次操作' }
export const tableLabels = { tracks: '歌曲档案', listening_sessions: '播放观察', task_runs: '历史任务', music_decisions: '音乐决策', exploration_rounds: '探索轮次', round_tracks: '轮次歌曲', audio_reviews: '音频评价', round_operations: '轮次操作', personality_snapshots: '人格快照', text_summary_versions: '文本归档' }
