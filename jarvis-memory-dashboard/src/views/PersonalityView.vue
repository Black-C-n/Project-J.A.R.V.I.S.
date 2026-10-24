<script setup>
import { ref, watch } from 'vue'
import { useResource, date } from '../composables/api'
import ResourceState from '../components/ResourceState.vue'
const version = ref('')
const { data, loading, error, load } = useResource()
const refresh = () => load('personality?' + new URLSearchParams({ version: version.value }))
watch(version, refresh); refresh()
const dimensions = { preferences: '偏好', aversions: '不偏好', curiosities: '探索兴趣', uncertain: '尚不确定', contradictions: '矛盾与变化' }
</script>
<template>
  <header class="page-heading"><p class="eyebrow">THE INNER UNIVERSE / 04</p><h1>Music <em>Personality.</em></h1><p class="subtitle">偏好随探索逐渐形成，每一个判断都有来处。</p></header><div class="toolbar"><label for="version">人格版本</label><select id="version" v-model="version"><option value="">当前生效版本</option><option v-for="v in data?.versions" :key="v.version" :value="String(v.version)">v{{ v.version }} · {{ v.status }}</option></select><button :disabled="loading" @click="refresh">↻ 刷新</button></div><ResourceState :loading="loading" :error="error" @retry="refresh" />
  <section v-if="data?.current" class="panel section"><p class="eyebrow">VERSION {{ data.current.version }} · {{ data.current.status }} · {{ data.details.stability || '未标注稳定性' }}</p><h2>当前音乐人格</h2><p class="long-text">{{ data.current.summary }}</p><small class="muted">记录于 {{ date(data.current.created_at_utc) }}</small></section><section v-else-if="data" class="panel empty personality-empty"><span class="empty-symbol">✧</span><h2>Still becoming.</h2><p>还没有已保存的人格快照。</p><p class="muted">已有 {{ data.eligible }} 条完整且版本匹配的直接听音评价。<br />人格总结需明确保存后才会出现在这里。</p></section>
  <div v-if="data?.current" class="two-col section"><section v-for="(label, key) in dimensions" :key="key" class="panel"><h2>{{ label }}</h2><ul v-if="data.details[key]?.length" class="insight-list"><li v-for="item in data.details[key]" :key="item">{{ item }}</li></ul><p v-else class="muted">暂无已保存的内容</p></section></div><div class="two-col section"><section class="panel"><h2>评价证据分布</h2><div v-for="e in data?.evidence" :key="e.evidence_type" class="artist-row"><span>{{ e.evidence_type }}</span><span class="badge">{{ e.count }} 条</span></div><p class="caption">只有完整且版本匹配的 DIRECT_AUDIO 才能作为听觉人格依据。TEXT_ONLY 仅为文本材料。</p></section><section class="panel"><h2>文本归档</h2><p v-if="data?.text_summary.length" class="long-text">{{ data.text_summary[0].summary }}</p><p v-else class="muted">暂无已保存的文本总结。</p><p class="caption">文本归档与听觉人格分别保存。</p></section></div>
</template>
