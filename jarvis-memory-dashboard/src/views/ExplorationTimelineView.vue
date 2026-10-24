<script setup>
import { ref, watch } from 'vue'
import { useResource, date, labels } from '../composables/api'
import ResourceState from '../components/ResourceState.vue'
import PageNav from '../components/PageNav.vue'
const type = ref('all'), search = ref(''), page = ref(0)
const { data, loading, error, load } = useResource()
function refresh() { load('timeline?' + new URLSearchParams({ type: type.value, q: search.value, page: page.value })) }
watch([type, search], () => { page.value = 0; refresh() }); watch(page, refresh); refresh()
</script>
<template>
  <header class="page-heading"><p class="eyebrow">THE JOURNEY / 03</p><h1>Exploration <em>Timeline.</em></h1><p class="subtitle">沿着时间的脉络，回看每一次探索与选择。</p></header><div class="toolbar"><input v-model="search" type="search" aria-label="搜索事件" placeholder="搜索事件或歌曲…" /><button :disabled="loading" @click="refresh">↻ 刷新</button></div><div class="filters section-small"><button :class="{ active: type === 'all' }" @click="type = 'all'">全部事件</button><button v-for="(label, key) in labels" :key="key" :class="{ active: type === key }" @click="type = key">{{ label }}</button></div><ResourceState :loading="loading" :error="error" @retry="refresh" /><div v-if="!loading && !error && !data?.items.length" class="panel empty">当前条件下没有事件。</div><div class="timeline"><article v-for="event in data?.items" :key="event.type + event.id" class="timeline-item"><div class="timeline-time">{{ date(event.time) }}<small>{{ labels[event.type] }}</small></div><div class="panel"><div class="section-heading"><h3>{{ event.title }}</h3><span class="badge">{{ event.status }}</span></div><p class="muted">{{ event.detail }}</p><details><summary>查看记录标识</summary><code>{{ event.id }}</code></details></div></article></div><PageNav v-if="data" :page="page" :total="data.total" :loading="loading" @change="page = $event" />
</template>
