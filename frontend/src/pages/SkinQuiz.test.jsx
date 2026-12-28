// Skin quiz page (Sprint 5)
import { beforeEach, describe, expect, test } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routerFuture } from '../test/setup.js'
import SkinQuiz from './SkinQuiz.jsx'
import { SKIN_PROFILE_KEY } from '../lib/skinQuiz.js'

const renderQuiz = () => render(<MemoryRouter future={routerFuture}><SkinQuiz /></MemoryRouter>)
const answer = (label) => fireEvent.click(screen.getByLabelText(label))
const next = () => fireEvent.click(screen.getByRole('button', { name: /Next|See my result/ }))

beforeEach(() => localStorage.clear())

describe('SkinQuiz page', () => {
  test('shows one question at a time with its number', () => {
    renderQuiz()
    expect(screen.getByText('Question 1 of 3')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /after washing your face/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled()
  })

  test('asks for an answer before moving on', () => {
    renderQuiz()
    next()
    expect(screen.getByText('Choose an answer to continue.')).toBeInTheDocument()
    expect(screen.getByText('Question 1 of 3')).toBeInTheDocument()
    answer('Shiny all over')
    expect(screen.queryByText('Choose an answer to continue.')).toBeNull()
  })

  test('Back keeps the earlier answer', () => {
    renderQuiz()
    answer('Shiny all over')
    next()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByLabelText('Shiny all over')).toBeChecked()
  })

  test('the last answer shows the result and saves it in the browser', () => {
    renderQuiz()
    answer('Tight, rough or flaky'); next()
    answer('It often turns red, itches or stings'); next()
    answer('Dryness'); next()
    expect(screen.getByRole('heading', { name: 'Dry and sensitive' })).toBeInTheDocument()
    expect(screen.getByText(/hyaluronic acid/)).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(SKIN_PROFILE_KEY))).toEqual({ type: 'Dry', sensitive: true, concern: 'dryness' })
  })

  test('screen readers hear the question number together with the question', () => {
    renderQuiz()
    expect(screen.getByRole('group', { name: /^Question 1 of 3: How does your skin feel/ })).toBeInTheDocument()
  })

  test('opening the page does not move focus; Next moves it to the new question', () => {
    renderQuiz()
    expect(document.activeElement).toBe(document.body)
    answer('Shiny all over'); next()
    expect(document.activeElement.tagName).toBe('LEGEND')
    expect(document.activeElement).toHaveTextContent('Question 2 of 3')
  })

  test('finishing moves focus to the result, so it is read out', () => {
    renderQuiz()
    answer('Shiny all over'); next()
    answer('Rarely or never'); next()
    answer('Breakouts and shine'); next()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Oily' }))
  })

  test('a saved result is shown straight away, and retaking starts over', () => {
    localStorage.setItem(SKIN_PROFILE_KEY, JSON.stringify({ type: 'Oily', sensitive: false, concern: 'acne' }))
    renderQuiz()
    expect(screen.getByRole('heading', { name: 'Oily' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Shop products for my skin' })).toHaveAttribute('href', '/products')
    fireEvent.click(screen.getByRole('button', { name: 'Retake the quiz' }))
    expect(screen.getByText('Question 1 of 3')).toBeInTheDocument()
    expect(localStorage.getItem(SKIN_PROFILE_KEY)).toBeNull()
  })
})
