<script setup>
import { ref, onMounted } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { api, signedIn } from './composables/api'
const route = useRoute()
const ready = ref(false), password = ref(''), error = ref(''), busy = ref(false)
const menus = [ ['纪念首页', 'Our Story', '/', '◈'], ['音乐档案', 'Music Library', '/library', '♫'], ['探索时间线', 'Timeline', '/timeline', '◷'], ['音乐人格', 'Personality', '/personality', '✧'], ['数据浏览', 'Database', '/database', '▤'], ['系统状态', 'System', '/system', '⌘'] ]
onMounted(async () => { try { await api('session'); signedIn.value = true } catch { signedIn.value = false } finally { ready.value = true } })
async function login() {
  busy.value = true; error.value = ''
  try { await api('login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: password.value }) }); signedIn.value = true; password.value = '' }
  catch (e) { error.value = e.message } finally { busy.value = false }
}
async function logout() { try { await api('logout', { method: 'POST' }); signedIn.value = false } catch (e) { error.value = e.message } }
</script>
<template>
  <div v-if="!ready" class="login-shell" role="status">正在连接记忆空间…</div>
  <div v-else-if="!signedIn" class="login-shell"><form class="login-card" @submit.prevent="login"><div class="brand-symbol">J.</div><p class="eyebrow">J.A.R.V.I.S. / PAUSED · NOT FORGOTTEN</p><h1>栗游的音乐小屋。</h1><p class="muted">每一次聆听，都留下自己的痕迹。项目暂停，记忆仍在。</p><label for="password">访问密码 · 可留空</label><input id="password" v-model="password" type="password" autocomplete="off" placeholder="留一句暗号，或者什么也不填" /><p v-if="error" class="error" role="alert">{{ error }}</p><button class="primary" :disabled="busy">{{ busy ? '正在进入…' : '进入记忆空间 →' }}</button><small>OPEN ARCHIVE · READ-ONLY MEMORY</small></form></div>
  <div v-else class="layout"><aside class="sidebar"><RouterLink to="/" class="brand"><div class="brand-symbol">J.</div><div><strong>J.A.R.V.I.S.</strong><small>MEMORY ARCHIVE</small></div></RouterLink><p class="nav-title">YOUR MEMORY SPACE</p><nav aria-label="主导航"><RouterLink v-for="m in menus" :key="m[2]" :to="m[2]" class="menu-item" exact-active-class="selected" :title="m[0]"><span class="nav-icon">{{ m[3] }}</span><div>{{ m[0] }}<small>{{ m[1] }}</small></div></RouterLink></nav><div class="sidebar-bottom"><span class="dot"></span>只读连接 · SQLite<small>Paused, not forgotten.</small></div></aside><main class="content"><header class="topbar"><span>ARCHIVE <span class="muted">/ {{ route.meta.title }}</span></span><div class="top-actions"><span class="tag">PAUSED · NOT FORGOTTEN</span><button class="quiet" @click="logout">回到门口</button></div></header><RouterView /><footer><span>J.A.R.V.I.S. MEMORY SYSTEM</span><span>只读访问 · 时间显示为北京时间</span></footer></main></div>
</template>
