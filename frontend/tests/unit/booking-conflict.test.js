import { describe, expect, it, vi } from 'vitest'
import { useScheduleConflict } from '../../src/booking/useScheduleConflict'
import { readSchedule } from '../../src/booking/useScheduleRefresh'
vi.mock('../../src/booking/useScheduleRefresh', () => ({ readSchedule: vi.fn() }))

describe.each(['concerts', 'windows'])('%s conflict', resource => {
  it('checks deleted rows and ignores late results after closing the draft', async () => {
    const { conflict, handleConflict } = useScheduleConflict()
    let respond
    readSchedule.mockReturnValueOnce(new Promise(resolve => { respond = resolve }))
    const pending = handleConflict({ response: { status: 404 } }, resource, 5)
    conflict.value = null
    respond([])
    await pending
    expect(conflict.value).toBeNull()
    readSchedule.mockResolvedValueOnce([{ id: 7, version: 2 }])
    await handleConflict({ response: { status: 404 } }, resource, 5)
    expect(conflict.value.state).toBe('missing')
  })

  it('requires a successful read after an empty version conflict and does not treat overlap as deletion', async () => {
    const { conflict, handleConflict, lookup } = useScheduleConflict()
    expect(await handleConflict({ response: { status: 409, data: { error: { code: 'CONCERT_OVERLAP' } } } }, resource, 7)).toBe(false)
    readSchedule.mockRejectedValueOnce(new Error()).mockResolvedValueOnce([{ id: 7, version: 2 }])
    await handleConflict({ response: { status: 409 } }, resource, 7)
    expect(conflict.value.state).toBe('unavailable')
    await lookup()
    expect(conflict.value.latest.version).toBe(2)
  })
})
