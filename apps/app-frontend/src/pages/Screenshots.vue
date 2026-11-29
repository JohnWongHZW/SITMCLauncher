<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import ScreenshotsPage from '@/components/ui/screenshots-page/index.vue'

defineOptions({ name: 'ScreenshotsPage' })

const route = useRoute()
const instanceId = computed(() =>
	typeof route.query.instance === 'string' ? route.query.instance : undefined,
)
</script>

<template>
	<div class="box-border h-full p-6">
		<ScreenshotsPage :key="instanceId" :instance-id="instanceId" show-heading />
	</div>
</template>
