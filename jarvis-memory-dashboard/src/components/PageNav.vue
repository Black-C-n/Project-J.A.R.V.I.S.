<script setup>
defineProps({ page: Number, total: Number, size: { type: Number, default: 20 }, loading: Boolean })
defineEmits(['change'])
</script>
<template><div class="pagination"><span>共 {{ total }} 条 · 第 {{ page + 1 }} / {{ Math.max(1, Math.ceil(total / size)) }} 页</span><div><button :disabled="page === 0 || loading" @click="$emit('change', page - 1)">上一页</button><button :disabled="(page + 1) * size >= total || loading" @click="$emit('change', page + 1)">下一页</button></div></div></template>
