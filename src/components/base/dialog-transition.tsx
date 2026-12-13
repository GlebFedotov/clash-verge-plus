import { Grow } from '@mui/material'
import type { TransitionProps } from '@mui/material/transitions'
import { forwardRef, type ReactElement } from 'react'

const TRANSITION_EASING = {
  enter: 'cubic-bezier(0.2, 0, 0, 1)',
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
} as const

export const DialogTransition = forwardRef(function DialogTransition(
  props: TransitionProps & { children: ReactElement<any, any> },
  ref: React.Ref<unknown>,
) {
  return <Grow ref={ref} easing={TRANSITION_EASING} {...props} />
})
