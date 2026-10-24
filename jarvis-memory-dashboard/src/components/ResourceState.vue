<script setup>
defineProps({ loading: Boolean, error: String })
defineEmits(['retry'])
</script>
<template><div v-if="error" class="notice error" role="alert">{{ error }} <button @click="$emit('retry')">重试</button></div><div v-else-if="loading" class="notice" role="status">正在读取最新记录…</div></template>
