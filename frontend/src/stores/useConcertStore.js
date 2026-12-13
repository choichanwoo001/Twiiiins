import { defineStore } from 'pinia'
import { createListActions } from './listActions'
import { ref } from 'vue'
import { concertService } from '../services'

export const useConcertStore = defineStore('concert', () => {
  // 상태
  const concerts = ref([])
  const upcomingConcerts = ref([])
  const pastConcerts = ref([])
  const actions = createListActions()
  const updateFilteredConcerts = () => {
    upcomingConcerts.value = concerts.value.filter(concert => !concert.isPast)
    pastConcerts.value = concerts.value.filter(concert => concert.isPast)
  }

  const concertList = actions.list('콘서트', () => concertService.getAllConcerts(), data => {
    concerts.value = data
    updateFilteredConcerts()
  })
  const loadConcerts = concertList.load
  const addConcert = concertList.change('생성', (concertData) => concertService.createConcert(concertData))
  const updateConcert = concertList.change('수정', (id, concertData) => concertService.updateConcert(id, concertData))
  const deleteConcert = concertList.change('삭제', (id) => concertService.deleteConcert(id))
  const moveToPast = concertList.change('이동', (id) => concertService.moveToPastEvent(id))
  const moveToUpcoming = concertList.change('이동', (id) => concertService.moveToUpcomingEvent(id))
  const triggerAutoMove = concertList.change('이동', () => concertService.triggerAutoMove())

  const moveToPastEvent = moveToPast
  const moveToUpcomingEvent = moveToUpcoming

  return {
    ...actions.state,
    // 상태
    concerts,
    upcomingConcerts,
    pastConcerts,
    // 액션
    loadConcerts,
    addConcert,
    updateConcert,
    deleteConcert,
    moveToPast,
    moveToUpcoming,
    moveToPastEvent,
    moveToUpcomingEvent,
    triggerAutoMove
  }
})
