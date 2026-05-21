<template>
  <div class="placeholder-card">
    <q-icon :name="icon" size="40px" color="grey-7" />
    <div class="ph-label">{{ label }}</div>
    <div class="ph-sub">Sedang dalam pengembangan</div>
  </div>
</template>

<script setup>
defineProps({
  label: { type: String, required: true },
  icon:  { type: String, default: 'hourglass_empty' },
});
</script>

<style lang="scss" scoped>
.placeholder-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 48px 24px;
  margin: 16px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--r);
  text-align: center;
}

.ph-label {
  font-size: 14px;
  font-weight: 600;
  color: var(--text2);
}

.ph-sub {
  font-size: 12px;
  color: var(--text3);
}
</style>
