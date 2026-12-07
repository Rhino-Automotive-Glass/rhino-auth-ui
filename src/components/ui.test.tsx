import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FormError, FormNotice, SubmitButton } from './ui'

describe('shared form UI', () => {
  it('announces errors and hides the decorative icon', () => {
    render(<FormError message="Invalid login credentials" />)

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Invalid login credentials')
    expect(alert.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('renders nothing without an error', () => {
    const { container } = render(<FormError message={null} />)
    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    ['success', 'status'],
    ['muted', 'status'],
    ['error', 'alert'],
  ] as const)('announces a %s notice as %s', (tone, role) => {
    render(<FormNotice tone={tone} className="">Done</FormNotice>)
    expect(screen.getByRole(role)).toHaveTextContent('Done')
  })

  it('hides the spinner from assistive technology while loading', () => {
    render(<SubmitButton loading label="Sign in" loadingLabel="Signing in..." />)

    const button = screen.getByRole('button', { name: 'Signing in...' })
    expect(button).toBeDisabled()
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})
