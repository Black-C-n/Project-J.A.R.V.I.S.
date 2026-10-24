<script setup>
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useResource, tableLabels } from '../composables/api'
import ResourceState from '../components/ResourceState.vue'
import PageNav from '../components/PageNav.vue'
const route = useRoute(), router = useRouter(), search = ref(''), page = ref(0)
const table = ref(Object.hasOwn(tableLabels, route.query.table) ? route.query.table : 'tracks')
const { data, loading, error, load } = useResource()
function refresh() { load('records?' + new URLSearchParams({ table: table.value, q: search.value, page: page.value })) }
watch(table, () => { search.value = ''; page.value = 0; router.replace({ query: { table: table.value } }); refresh() })
watch(() => route.query.table, value => { if (Object.hasOwn(tableLabels, value)) table.value = value })
watch(search, () => { page.value = 0; refresh() }); watch(page, refresh); refresh()
function exportPage() { const blob = new Blob([JSON.stringify({ table: table.value, ...data.value }, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = `${table.value}-page-${page.value + 1}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
</script>
<template>
  <header class="page-heading"><p class="eyebrow">UNDER THE SURFACE / 05</p><h1>Memory <em>Database.</em></h1><p class="subtitle">浏览真实数据表，查看每一条记忆的原始字段。</p></header><div class="toolbar"><select v-model="table" aria-label="选择数据表"><option v-for="(label, key) in tableLabels" :key="key" :value="key">{{ label }} · {{ key }}</option></select><input v-model="search" aria-label="搜索表内字段" type="search" placeholder="搜索当前表所有公开字段…" /><button :disabled="loading" @click="refresh">↻ 刷新</button><button :disabled="!data?.items.length || loading || !!error" @click="exportPage">导出本页 JSON ↓</button></div><ResourceState :loading="loading" :error="error" @retry="refresh" /><div class="panel table-panel"><div class="section-heading table-title"><h2>{{ tableLabels[table] }}</h2><span class="badge">READ ONLY</span></div><div class="table-scroll"><table class="raw-table"><thead><tr><th v-for="field in data?.columns" :key="field">{{ field }}</th></tr></thead><tbody><tr v-for="(row, index) in data?.items" :key="index"><td v-for="field in data.columns" :key="field"><details v-if="String(row[field] ?? '').length > 90"><summary>{{ String(row[field]).slice(0, 65) }}…</summary><pre>{{ row[field] }}</pre></details><span v-else :class="{ muted: row[field] === null }">{{ row[field] === null ? 'NULL' : row[field] }}</span></td></tr></tbody></table></div><div v-if="!loading && !error && !data?.items.length" class="empty">该表暂无匹配的记录。</div><PageNav v-if="data" :page="page" :total="data.total" :loading="loading" @change="page = $event" /></div><p class="caption">每页 20 条 · 仅展示允许公开的字段 · 长内容可展开查看 · 导出仅包含当前页</p>
</template>
