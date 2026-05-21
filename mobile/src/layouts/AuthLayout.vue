<template>
  <q-layout view="lHh lpr lFf">
    <q-page-container>
      <q-page class="auth-page flex flex-center">
        <router-view />
      </q-page>
    </q-page-container>
  </q-layout>
</template>

<style lang="scss" scoped>
.auth-page {
  background: var(--bg);
  min-height: 100vh;
  padding: 24px 20px;
  padding-top: calc(var(--safe-top) + 24px);
  padding-bottom: calc(var(--safe-bottom) + 24px);
}
</style>
