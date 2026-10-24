
<script setup>
import { useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <section class="coming-soon">
    <p class="eyebrow">
      WORKSPACE / {{ route.meta.number }}
    </p>

    <h1>{{ route.meta.title }}</h1>

    <p class="description">
      {{ route.meta.description }}
    </p>

    <div class="placeholder">
      <div class="symbol">✧</div>
      <h2>Something is taking shape.</h2>
      <p>这一部分正在规划中。</p>
      <span class="status">AWAITING DEVELOPMENT</span>
    </div>
  </section>
</template>

<style scoped>
.coming-soon {
  padding-top: 95px;
}

.eyebrow {
  color: #81c7e8;
  font-size: 11px;
  letter-spacing: 3px;
}

h1 {
  margin: 22px 0;
  color: #e9eff8;
  font-size: clamp(38px, 5vw, 65px);
  font-weight: 500;
  letter-spacing: -1px;
}

.description {
  color: #9eafc4;
  font-size: 14px;
  line-height: 2;
}

.placeholder {
  min-height: 330px;
  margin-top: 65px;
  padding: 35px 20px;
  background: #131e2e;
  border: 1px solid #27384d;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}

.symbol {
  color: #8ad8fa;
  font-size: 38px;
  margin-bottom: 20px;
}

.placeholder h2 {
  color: #e9eff8;
  font-size: 19px;
  font-weight: 500;
}

.placeholder p {
  color: #8095ad;
  font-size: 13px;
  margin-bottom: 25px;
}

.status {
  border: 1px solid #35536d;
  color: #88bddd;
  border-radius: 20px;
  padding: 9px 15px;
  font-size: 10px;
  letter-spacing: 1px;
}

@media (max-width: 600px) {
  .coming-soon {
    padding-top: 65px;
  }

  .placeholder {
    margin-top: 40px;
  }
}
</style>
