import React from 'react'

/**
 * Mock de `framer-motion` para os testes: `motion.*` vira a tag HTML
 * sem as props de animação e `AnimatePresence` só renderiza os filhos.
 *
 * Uso: `vi.mock('framer-motion', () => framerMotionMock())`
 *
 * Com `options`, o dublê serve para conferir o movimento: `reducedMotion` decide a preferência de movimento reduzido
 * (padrão: ligada) e `recordProps` grava as props de animação no DOM (`data-motion`, JSON) para o teste inspecionar o
 * preset que chegou ao nó animado.
 */
const MOTION_PROPS = new Set([
  'initial', 'animate', 'exit', 'variants', 'transition', 'whileTap', 'whileHover', 'whileDrag',
  'layout', 'layoutId', 'drag', 'dragConstraints', 'onAnimationComplete',
])

export interface FramerMotionMockOptions {
  reducedMotion?: () => boolean
  recordProps?: boolean
}

export function framerMotionMock(options: FramerMotionMockOptions = {}) {
  const cache: Record<string, React.FC<Record<string, unknown>>> = {}
  const passthrough = (tag: string) =>
    function Motion({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) {
      const domProps = Object.fromEntries(Object.entries(props).filter(([key]) => !MOTION_PROPS.has(key)))
      if (options.recordProps) {
        const motionProps = Object.fromEntries(Object.entries(props).filter(([key]) => MOTION_PROPS.has(key) && typeof props[key] !== 'function'))
        domProps['data-motion'] = JSON.stringify(motionProps)
      }
      return React.createElement(tag, domProps, children)
    }
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    MotionConfig: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, { get: (_, tag: string) => (cache[tag] ??= passthrough(tag)) }),
    useReducedMotion: () => (options.reducedMotion ? options.reducedMotion() : true),
    useIsPresent: () => true,
    useAnimate: () => [{ current: null }, () => Promise.resolve()],
    useMotionValue: (value: unknown) => ({ get: () => value, set: () => {} }),
    useTransform: (source: { get: () => unknown }, transform: (value: unknown) => unknown) => transform(source.get()),
    animate: () => ({ stop: () => {} }),
  }
}

/** Props de animação gravadas por `framerMotionMock({ recordProps: true })`. */
export const motionPropsOf = (element: Element) => JSON.parse(element.getAttribute('data-motion') ?? '{}') as Record<string, unknown>
