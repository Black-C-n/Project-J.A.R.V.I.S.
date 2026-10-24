
import { createRouter, createWebHistory } from 'vue-router'
import DashboardView from '../views/DashboardView.vue'
import DatabaseView from '../views/DatabaseView.vue'
import MusicLibraryView from '../views/MusicLibraryView.vue'
import ExplorationTimelineView from '../views/ExplorationTimelineView.vue'
import PersonalityView from '../views/PersonalityView.vue'
import SystemView from '../views/SystemView.vue'

const routes = [
  { path: '/database', component: DatabaseView, meta: { title: 'Database' } },
  {
    path: '/',
    name: 'dashboard',
    component: DashboardView,
    meta: {
      title: 'Our Story',
    },
  },
  {
    path: '/library',
    name: 'library',
    component: MusicLibraryView,
    meta: {
      title: 'Music Library',
      number: '02',
    },
  },
  {
    path: '/timeline',
    name: 'timeline',
    component: ExplorationTimelineView,
    meta: {
      title: 'Exploration Timeline',
      number: '03',
    },
  },
  {
    path: '/personality',
    name: 'personality',
    component: PersonalityView,
    meta: {
      title: 'Music Personality',
      number: '04',
    },
  },
  {
    path: '/system',
    name: 'system',
    component: SystemView,
    meta: {
      title: 'System',
      number: '05',
    },
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/',
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

export default router
