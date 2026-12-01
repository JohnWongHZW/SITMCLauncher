import { createRouter, createWebHistory } from 'vue-router'

/**
 * Configures application routing with lazy page imports.
 *
 * This launcher only serves the login, update, and launch surfaces: content
 * browsing, user-created instances, and the Lab tools are unrouted on purpose.
 */
export default new createRouter({
	history: createWebHistory(),
	routes: [
		{
			path: '/',
			name: 'Home',
			component: () => import('@/pages/Index.vue'),
			meta: {
				breadcrumb: [{ name: 'Home' }],
			},
		},
		{
			path: '/skins',
			name: 'Skins',
			component: () => import('@/pages/Skins.vue'),
			meta: {
				breadcrumb: [{ name: 'Skins' }],
			},
		},
		{
			path: '/friend-sites',
			name: 'FriendSites',
			component: () => import('@/pages/FriendSites.vue'),
			meta: {
				breadcrumb: [{ name: 'Friend sites' }],
			},
		},
		{
			path: '/worlds',
			name: 'Worlds',
			component: () => import('@/pages/Worlds.vue'),
			meta: {
				breadcrumb: [{ name: 'Worlds' }],
			},
		},
		{
			path: '/map',
			name: 'Map',
			component: () => import('@/pages/Map.vue'),
			meta: {
				breadcrumb: [{ name: 'Map' }],
			},
		},
		{
			path: '/docs',
			name: 'Docs',
			component: () => import('@/pages/Docs.vue'),
			meta: {
				breadcrumb: [{ name: 'Docs' }],
			},
		},
		{
			path: '/downloads',
			name: 'Downloads',
			component: () => import('@/pages/Downloads.vue'),
			meta: {
				breadcrumb: [{ name: 'Downloads' }],
			},
		},
		{
			path: '/settings',
			name: 'Settings',
			component: () => import('@/pages/Settings.vue'),
			meta: {
				breadcrumb: [{ name: 'Settings' }],
			},
		},
		{
			path: '/help/drop',
			name: 'DropHelp',
			component: () => import('@/pages/help/DropHelp.vue'),
			meta: {
				breadcrumb: [{ name: 'Drop help' }],
			},
		},
		{
			path: '/screenshots',
			name: 'Screenshots',
			component: () => import('@/pages/Screenshots.vue'),
			meta: { breadcrumb: [{ name: 'Screenshots' }] },
		},
		{
			path: '/library',
			name: 'Library',
			component: () => import('@/pages/library/Index.vue'),
			meta: {
				breadcrumb: [{ name: 'Library' }],
				pageTransitionGroup: 'library',
			},
			children: [
				{
					path: '',
					name: 'Overview',
					component: () => import('@/pages/library/Overview.vue'),
				},
			],
		},
		{
			path: '/instance/:id/worlds',
			redirect: (route) => ({
				name: 'Worlds',
				query: { ...route.query, instance: route.params.id },
			}),
		},
		{
			path: '/instance/:id/screenshots',
			redirect: (route) => ({
				name: 'Screenshots',
				query: { ...route.query, instance: route.params.id },
			}),
		},
		{
			path: '/instance/:id',
			name: 'Instance',
			component: () => import('@/pages/instance/Index.vue'),
			props: true,
			meta: {
				pageTransitionGroup: 'instance',
			},
			children: [
				{
					path: '',
					name: 'InstanceOverview',
					component: () => import('@/pages/instance/Overview.vue'),
					meta: {
						useRootContext: true,
					},
				},
				{
					path: 'logs',
					name: 'Logs',
					component: () => import('@/pages/instance/Logs.vue'),
					meta: {
						renderMode: 'fixed',
						useRootContext: true,
						breadcrumb: [{ name: 'Logs' }],
					},
				},
			],
		},
		{
			path: '/:pathMatch(.*)*',
			name: 'NotFound',
			redirect: '/',
		},
	],
	linkActiveClass: 'router-link-active',
	linkExactActiveClass: 'router-link-exact-active',
	scrollBehavior(to, from) {
		if (to.path === from.path) return
		// Sometimes Vue's scroll behavior is not working as expected, so we need to manually scroll to top (especially on Linux)
		document.querySelector('.app-viewport')?.scrollTo(0, 0)
		return {
			el: '.app-viewport',
			top: 0,
		}
	},
})
