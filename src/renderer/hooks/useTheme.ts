import { useEffect } from 'react'
import type { CustomTheme } from '../../shared/types'

const THEME_CLASSES = [
  'theme-dark','theme-light','theme-gruvbox','theme-midnight',
  'theme-catppuccin-mocha','theme-catppuccin-latte','theme-nord',
  'theme-dracula','theme-tokyo-night','theme-one-dark',
  'theme-solarized','theme-material','theme-high-contrast',
  'theme-cobalt','theme-rose-pine','theme-custom'
]

export function useTheme(theme: string, customTheme?: CustomTheme) {
  useEffect(() => {
    const body = document.body
    // Remove all existing theme classes
    THEME_CLASSES.forEach(c => body.classList.remove(c))
    body.classList.add(`theme-${theme}`)

    if (theme === 'custom' && customTheme) {
      const vars: Record<keyof CustomTheme, string> = {
        bg: '--bg',
        surface: '--surface',
        surface2: '--surface2',
        text: '--text',
        textMuted: '--text-muted',
        accent: '--accent',
        accentHover: '--accent-hover',
        border: '--border',
        danger: '--danger',
        success: '--success'
      }
      for (const [key, cssVar] of Object.entries(vars)) {
        const val = customTheme[key as keyof CustomTheme]
        if (val) body.style.setProperty(cssVar, val)
      }
      // sidebar same as bg for custom
      body.style.setProperty('--sidebar-bg', customTheme.bg)
    } else {
      // Clear inline custom vars
      const props = ['--bg','--surface','--surface2','--text','--text-muted','--accent','--accent-hover','--border','--danger','--success','--sidebar-bg']
      props.forEach(p => body.style.removeProperty(p))
    }
  }, [theme, customTheme])
}
