import { defineStore } from 'pinia'
import { createListActions } from './listActions'
import { ref } from 'vue'
import { photoService, videoService, musicService, newsService, equipmentService } from '../services'

export const useMediaStore = defineStore('media', () => {
  // 상태
  const photoGroups = ref([])
  const videos = ref([])
  const musicItems = ref([])
  const newsItems = ref([])
  const equipmentItems = ref([])
  const actions = createListActions()
  const photoGroupsList = actions.list('사진 그룹', () => photoService.getAllPhotoGroups(), data => {
    photoGroups.value = data
  })
  const loadPhotoGroups = photoGroupsList.load
  const addPhotoGroup = photoGroupsList.change('생성', (groupData) => photoService.createPhotoGroup(groupData))
  const updatePhotoGroup = photoGroupsList.change('수정', (id, groupData) => photoService.updatePhotoGroup(id, groupData))
  const deletePhotoGroup = photoGroupsList.change('삭제', (id) => photoService.deletePhotoGroup(id))

  const videoList = actions.list('비디오', () => videoService.getAllVideos(), data => {
    videos.value = data
  })
  const loadVideos = videoList.load
  const addVideo = videoList.change('생성', (videoData) => videoService.createVideo(videoData))
  const updateVideo = videoList.change('수정', (id, videoData) => videoService.updateVideo(id, videoData))
  const deleteVideo = videoList.change('삭제', (id) => videoService.deleteVideo(id))

  const music = actions.list('음악', () => musicService.getAllMusic(), data => {
    musicItems.value = data
  })
  const loadMusic = music.load
  const addMusic = music.change('생성', (musicData) => musicService.createMusic(musicData))
  const updateMusic = music.change('수정', (id, musicData) => musicService.updateMusic(id, musicData))
  const deleteMusic = music.change('삭제', (id) => musicService.deleteMusic(id))

  const news = actions.list('뉴스', () => newsService.getAllNews(), data => {
    newsItems.value = data
  })
  const loadNews = news.load
  const addNews = news.change('생성', (newsData) => newsService.createNews(newsData))
  const updateNews = news.change('수정', (id, newsData) => newsService.updateNews(id, newsData))
  const deleteNews = news.change('삭제', (id) => newsService.deleteNews(id))

  const equipment = actions.list('장비', () => equipmentService.getAllEquipment(), data => {
    equipmentItems.value = data
  })
  const loadEquipment = equipment.load
  const addEquipment = equipment.change('생성', (equipmentData) => equipmentService.createEquipment(equipmentData))
  const updateEquipment = equipment.change('수정', (id, equipmentData) => equipmentService.updateEquipment(id, equipmentData))
  const deleteEquipment = equipment.change('삭제', (id) => equipmentService.deleteEquipment(id))

  const loadAllMedia = () => actions.run(() => Promise.all([
    photoGroupsList.fetch(), videoList.fetch(), music.fetch(), news.fetch(), equipment.fetch()
  ]), '미디어 데이터를 불러오지 못했습니다.')

  return {
    ...actions.state,
    // 상태
    photoGroups,
    videos,
    musicItems,
    newsItems,
    equipmentItems,
    // 액션
    loadPhotoGroups,
    addPhotoGroup,
    updatePhotoGroup,
    deletePhotoGroup,
    loadVideos,
    addVideo,
    updateVideo,
    deleteVideo,
    loadMusic,
    addMusic,
    updateMusic,
    deleteMusic,
    loadNews,
    addNews,
    updateNews,
    deleteNews,
    loadEquipment,
    addEquipment,
    updateEquipment,
    deleteEquipment,
    loadAllMedia
  }
})
