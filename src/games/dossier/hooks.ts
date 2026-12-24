import { useEffect, type RefObject } from 'react'

/** As the file shuts or comes back, brings the folder's top back into view if it is above the screen */
export function useFolderInView(board: RefObject<HTMLElement | null>, phase: 'study' | 'ask' | 'reveal') {
  useEffect(() => {
    if (phase === 'study') return
    const folder = board.current?.querySelector<HTMLElement>('.ds-folder')
    if (folder && folder.getBoundingClientRect().top < parseFloat(getComputedStyle(folder).scrollMarginTop)) folder.scrollIntoView({ block: 'start' })
  }, [board, phase])
}
