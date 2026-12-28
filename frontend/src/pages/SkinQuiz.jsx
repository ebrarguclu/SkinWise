import { useEffect, useRef, useState } from 'react'
import PageHeader from '../components/PageHeader.jsx'
import Button from '../components/Button.jsx'
import { QUESTIONS, clearSkinProfile, loadSkinProfile, saveSkinProfile, skinLabel, skinProfile } from '../lib/skinQuiz.js'
import './SkinQuiz.css'

// One short tip for the thing she most wants to improve
const TIPS = {
  acne: 'Look for light, oil-free products and use sunscreen every day.',
  dryness: 'Look for rich creams with hyaluronic acid or ceramides.',
  redness: 'Look for fragrance-free, gentle products and patch-test new ones.',
  dullness: 'Look for vitamin C serums and gentle exfoliation once or twice a week.',
}

// Skin quiz (Sprint 5): three questions, one at a time; the result is kept in this browser.
export default function SkinQuiz() {
  const [result, setResult] = useState(() => loadSkinProfile())
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState({})
  const [error, setError] = useState('')
  const questionRef = useRef(null)
  const resultRef = useRef(null)
  const moved = useRef(false) // focus moves only after Next, Back, Retake or finishing, not on page load

  const question = QUESTIONS[step]
  const last = step === QUESTIONS.length - 1

  // Keyboard and screen-reader focus follows the quiz: to each new question, then to the result
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    ;(result ? resultRef : questionRef).current?.focus()
  }, [step, result])

  const goTo = (nextStep) => {
    moved.current = true
    setStep(nextStep)
    setError('')
  }

  const choose = (value) => {
    setAnswers({ ...answers, [question.id]: value })
    setError('')
  }

  const next = (e) => {
    e.preventDefault()
    if (!answers[question.id]) {
      setError('Choose an answer to continue.')
      return
    }
    if (!last) {
      goTo(step + 1)
      return
    }
    const profile = skinProfile(answers)
    saveSkinProfile(profile)
    moved.current = true
    setResult(profile)
  }

  const retake = () => {
    clearSkinProfile()
    setAnswers({})
    goTo(0)
    setResult(null)
  }

  if (result) {
    return (
      <div className="container section quiz">
        <PageHeader title="Your skin quiz" subtitle="We mark the products that suit your skin across the store." />
        <section className="card quiz-card quiz-result" aria-live="polite">
          <p className="muted">Your skin</p>
          <h2 ref={resultRef} tabIndex={-1}>{skinLabel(result)}</h2>
          {result.concern && <p>{TIPS[result.concern]}</p>}
          <div className="row gap-s wrap">
            <Button to="/products">Shop products for my skin</Button>
            <Button variant="outline" onClick={retake}>Retake the quiz</Button>
          </div>
          <p className="muted quiz-note">Your answers are saved only in this browser.</p>
        </section>
      </div>
    )
  }

  return (
    <div className="container section quiz">
      <PageHeader title="Skin quiz" subtitle="Three quick questions, then we mark the products that suit your skin." />
      <form className="card quiz-card" onSubmit={next} noValidate>
        <p className="muted quiz-step" aria-hidden="true">Question {step + 1} of {QUESTIONS.length}</p>
        <div className="quiz-progress" aria-hidden="true"><span style={{ width: `${((step + 1) / QUESTIONS.length) * 100}%` }} /></div>
        <fieldset aria-describedby="quiz-error">
          <legend ref={questionRef} tabIndex={-1}>
            <span className="sr-only">Question {step + 1} of {QUESTIONS.length}: </span>{question.text}
          </legend>
          {question.options.map((o) => (
            <label key={o.value} className="quiz-option">
              <input
                type="radio"
                name={question.id}
                value={o.value}
                checked={answers[question.id] === o.value}
                onChange={() => choose(o.value)}
              />
              <span>{o.label}</span>
            </label>
          ))}
        </fieldset>
        <p id="quiz-error" className="quiz-error" aria-live="polite">{error}</p>
        <div className="row between gap-s">
          <Button variant="outline" onClick={() => goTo(step - 1)} disabled={step === 0}>Back</Button>
          <Button type="submit">{last ? 'See my result' : 'Next'}</Button>
        </div>
      </form>
    </div>
  )
}
