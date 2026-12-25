// The short text conversation that keeps a missed caller engaged until the
// owner calls. Every word we send is written here: nothing is generated, so it
// cannot invent a price, a promise or an appointment.
//
// lib/text-replies.ts runs it on real texts for numbers with ask_questions on.
// /demo runs it in the browser.

export type Field = 'job' | 'area' | 'when' | 'contact'

export type Intake = {
  business: string
  status: 'asking' | 'done' | 'stopped'
  /** Index of the question waiting for an answer. */
  step: number
  answers: Partial<Record<Field, string>>
  /** Things the customer asked or added that the owner should answer. */
  forOwner: string[]
  urgent: boolean
  /** One question can be repeated once per conversation, never more. */
  detoured: boolean
}

export const QUESTIONS: readonly { field: Field; ask: string }[] = [
  { field: 'job', ask: 'What do you need help with?' },
  { field: 'area', ask: 'What city or zip code is the job in?' },
  { field: 'when', ask: 'How soon do you need it done?' },
  { field: 'contact', ask: "Last one: what's your name, and when is a good time to call?" },
]

/** Opener, three more questions, one repeat, one sign-off. */
export const MAX_TEXTS = QUESTIONS.length + 2

const OPT_OUT = /^(stop|stopall|stop all|unsubscribe|cancel|end|quit|revoke|optout|opt out|opt-out)[.!]*$/i
const OPT_IN = /^(start|unstop)[.!]*$/i
const HELP = /^(help|info)[.!]*$/i
const DANGER =
  /\b(gas leak|leaking gas|smell(s|ing)?( like)? gas|carbon monoxide|electrocuted|sparks|sparking|smoke(?! ?(detector|alarm))|smoking|fire(?! ?(alarm|place|pit|extinguisher|sprinkler|door|damper|wall)))\b/i
const WANTS_PERSON = /\b(real person|a person|a human|speak (to|with)|talk (to|with)|just call|call me)\b/i
const SMALL_TALK = /^((hi|hello|hey|yo|yes|yeah|ok|okay|hola|good (morning|afternoon|evening))( there)?|who('|’)?s? (is )?this)[\s.!?]*$/i
const ASKS_SOMETHING = /\?|^(how much|how long|do you|are you|can you|what does|what do you)\b/i

export function startIntake(businessName: string): { state: Intake; reply: string } {
  const business = businessName.trim().replace(/\s+/g, ' ').slice(0, 40) || 'the office'
  return {
    state: { business, status: 'asking', step: 0, answers: {}, forOwner: [], urgent: false, detoured: false },
    reply: `Hi, this is ${business}. Sorry we missed your call! ${QUESTIONS[0].ask} Reply STOP to opt out.`,
  }
}

/** Words the phone carrier answers for us. We stay quiet on all of them. */
export function carrierKeyword(text: string): 'stop' | 'start' | 'help' | null {
  const message = text.trim().replace(/\s+/g, ' ')
  if (OPT_OUT.test(message)) return 'stop'
  if (OPT_IN.test(message)) return 'start'
  return HELP.test(message) ? 'help' : null
}

/** Keeps listening for the owner without asking anything. */
export function quietIntake(state: Intake): Intake {
  return state.status === 'asking' ? { ...state, status: 'done' } : state
}

/** Takes one customer text. A null reply means we stay quiet. */
export function answerIntake(state: Intake, text: string): { state: Intake; reply: string | null } {
  const message = text.trim().replace(/\s+/g, ' ').slice(0, 500)
  const keyword = carrierKeyword(message)
  if (keyword === 'stop') return { state: { ...state, status: 'stopped' }, reply: null }
  // Opting back in lets the owner text again. It does not restart the questions.
  if (keyword === 'start' && state.status === 'stopped') return { state: { ...state, status: 'done' }, reply: null }
  if (!message || keyword || state.status === 'stopped') return { state, reply: null }

  const keepForOwner = [...state.forOwner, message]
  if (DANGER.test(message) && !state.urgent) {
    const answers = state.answers.job ? state.answers : { ...state.answers, job: message }
    return {
      state: { ...state, status: 'done', urgent: true, answers, forOwner: state.answers.job ? keepForOwner : state.forOwner },
      reply: `If anyone could be in danger, get out and call 911 now. This is marked urgent for ${state.business}.`,
    }
  }
  if (state.status === 'done') return { state: { ...state, forOwner: keepForOwner }, reply: null }

  const { field } = QUESTIONS[state.step]
  const last = state.step === QUESTIONS.length - 1

  if (!last && WANTS_PERSON.test(message)) {
    return {
      state: { ...state, status: 'done', forOwner: keepForOwner },
      reply: `Will do. ${state.business} has your number and will call you.`,
    }
  }

  if (field === 'job' && !state.detoured && SMALL_TALK.test(message)) {
    return { state: { ...state, detoured: true }, reply: `This is ${state.business}, getting back to your call. ${QUESTIONS[0].ask}` }
  }

  // "How much for a water heater?" already says what the job is. After that, a
  // question is not an answer, so it is saved and the same thing is asked once more.
  const isQuestion = ASKS_SOMETHING.test(message)
  if (isQuestion && field !== 'job' && !state.detoured) {
    return {
      state: { ...state, detoured: true, forOwner: keepForOwner },
      reply: `${state.business} will answer that when they call. ${QUESTIONS[state.step].ask}`,
    }
  }

  const next: Intake = {
    ...state,
    answers: isQuestion && field !== 'job' ? state.answers : { ...state.answers, [field]: message },
    forOwner: isQuestion ? keepForOwner : state.forOwner,
    step: last ? state.step : state.step + 1,
    status: last ? 'done' : 'asking',
  }
  if (last) return { state: next, reply: `Thank you. ${state.business} has everything and will call you.` }
  const lead = isQuestion ? `${state.business} will go over that when they call.` : 'Got it.'
  return { state: next, reply: `${lead} ${QUESTIONS[next.step].ask}` }
}
