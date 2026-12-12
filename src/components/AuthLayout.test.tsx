import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthLayout } from './AuthLayout'

// Next.js warns once per image path, so each test uses its own path.
function renderLayout(backgroundImage: string) {
  return render(
    <AuthLayout
      backgroundImage={backgroundImage}
      backgroundAlt="Windshield installation"
      title="Rhino Access"
    >
      <p>form</p>
    </AuthLayout>,
  )
}

describe('AuthLayout', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('fetches the background early, since it is the largest paint', () => {
    renderLayout('/priority-background.webp')

    const background = screen.getByAltText('Windshield installation')
    expect(background).not.toHaveAttribute('loading', 'lazy')
    expect(background).toHaveAttribute('fetchpriority', 'high')
  })

  it('marks the screen as Spanish, even in an app whose page is English', () => {
    const { container } = renderLayout('/lang-background.webp')

    expect(container.firstElementChild).toHaveAttribute('lang', 'es')
  })

  it('needs no next.config image settings in the consuming app', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    renderLayout('/config-background.webp')

    expect(warn).not.toHaveBeenCalled()
  })
})
