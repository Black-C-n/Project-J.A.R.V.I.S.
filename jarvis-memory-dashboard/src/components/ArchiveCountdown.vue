<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
const deadline = Date.parse('2027-01-11T23:59:59+08:00')
const now = ref(Date.now())
let timer
onMounted(() => { timer = window.setInterval(() => { now.value = Date.now() }, 1000) })
onBeforeUnmount(() => window.clearInterval(timer))
const remaining = computed(() => Math.max(0, Math.ceil((deadline - now.value) / 1000)))
const parts = computed(() => [[Math.floor(remaining.value / 86400), '天'], [Math.floor(remaining.value / 3600) % 24, '时'], [Math.floor(remaining.value / 60) % 60, '分'], [remaining.value % 60, '秒']])
</script>
<template>
  <section class="countdown" aria-label="服务器到期倒计时">
    <div class="countdown-heading"><span class="light"></span>{{ remaining ? '这间音乐小屋，还会亮着灯' : '约定的服务器期限已到' }}</div>
    <div class="countdown-digits" role="timer" aria-live="off"><div v-for="part in parts" :key="part[1]"><strong>{{ String(part[0]).padStart(2, '0') }}</strong><span>{{ part[1] }}</span></div></div>
    <p><time datetime="2027-01-11T23:59:59+08:00">2027.01.11 · 23:59:59</time> 北京时间</p>
    <small>{{ remaining ? '服务器期限倒计时 · 按当前设备时间计算' : '期限不代表此刻的服务状态；留下的代码与记忆仍值得妥善保管。' }}</small>
  </section>
</template>
<style scoped>
.countdown{padding:27px 30px;background:#132322;border:1px solid #344641;border-radius:12px}.countdown-heading{color:#c5c9b9;font-size:12px;letter-spacing:1px}.light{display:inline-block;width:6px;height:6px;background:#d7b575;box-shadow:0 0 12px #d7b57566;border-radius:50%;margin-right:10px}.countdown-digits{display:flex;gap:26px;margin:23px 0 18px}.countdown-digits>div{display:flex;align-items:baseline;gap:8px}.countdown-digits strong{font:400 clamp(28px,3.5vw,48px)/1.1 Georgia,serif;color:#eee2c9;font-variant-numeric:tabular-nums;min-width:1.1em}.countdown-digits span{font-size:10px;color:#8d9b8f}.countdown p{font-size:11px;color:#a4b0a5;margin:0 0 9px;letter-spacing:1px}.countdown small{font-size:10px;color:#7e9388;line-height:1.7;display:block}@media(max-width:600px){.countdown{padding:22px}.countdown-digits{gap:20px;justify-content:space-between}.countdown-digits>div{gap:5px}.countdown-digits strong{font-size:32px}.countdown p{font-size:10px;letter-spacing:0}}
</style>
