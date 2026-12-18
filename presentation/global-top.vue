<template>
  <div
    v-if="$nav.currentPage > 1"
    class="fixed top-4 right-5 flex items-center gap-2 pointer-events-none select-none z-10"
  >
    <img src="/logos/logo-dlu.png" alt="DLU" class="w-12 h-12 object-cover" />
    <img src="/logos/it-dlu.png" alt="IT DLU" class="w-10 h-10 object-contain" />
  </div>
</template>
