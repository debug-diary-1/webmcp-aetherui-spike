import {
  defineAeInput,
  defineAeSelect,
  defineAeSwitch,
  defineAeButton,
} from '@aetherui-kit/core'

defineAeInput()
defineAeSelect()
defineAeSwitch()
defineAeButton()

const PLAN_OPTIONS = [
  { value: 'free', label: 'Free' },
  { value: 'pro', label: 'Pro' },
]

// A host element that owns one imperative tool for as long as it is connected.
class ProfilePanel extends HTMLElement {
  #controller = null
  registration = null

  connectedCallback() {
    this.innerHTML = '<ae-input name="displayName" label="Display name"></ae-input>'
    if (!('modelContext' in document)) return
    this.#controller = new AbortController()
    this.registration = document.modelContext
      .registerTool(
        {
          name: this.getAttribute('tool-name') ?? 'set_display_name',
          description: 'Set the display name shown on the profile panel.',
          inputSchema: {
            type: 'object',
            properties: { displayName: { type: 'string' } },
            required: ['displayName'],
          },
          annotations: { readOnlyHint: false },
          execute: async ({ displayName }) => {
            const input = this.querySelector('ae-input')
            input.value = displayName
            await input.updateComplete
            return { displayName: input.value }
          },
        },
        { signal: this.#controller.signal }
      )
      .then(
        () => ({ ok: true }),
        (e) => ({ ok: false, error: `${e.name}: ${e.message}` })
      )
  }

  disconnectedCallback() {
    this.#controller?.abort()
  }
}
customElements.define('profile-panel', ProfilePanel)

// Light DOM child projected through a slot: the <input> stays a child of the form.
class FieldWrap extends HTMLElement {
  constructor() {
    super()
    this.attachShadow({ mode: 'open' }).innerHTML = '<label part="base"><slot></slot></label>'
  }
}
customElements.define('field-wrap', FieldWrap)

// Native input inside a shadow root, element not form-associated.
class ShadowField extends HTMLElement {
  constructor() {
    super()
    this.attachShadow({ mode: 'open' }).innerHTML = '<input name="nickname" type="text">'
  }
}
customElements.define('shadow-field', ShadowField)

// Form-associated custom element with no shadow root: value lives on the host.
class PlainFace extends HTMLElement {
  static formAssociated = true
  #internals = this.attachInternals()
  #value = ''
  get form() {
    return this.#internals.form
  }
  get name() {
    return this.getAttribute('name')
  }
  get type() {
    return this.localName
  }
  get value() {
    return this.#value
  }
  set value(v) {
    this.#value = String(v)
    this.#internals.setFormValue(this.#value)
  }
}
customElements.define('plain-face', PlainFace)

// Hand-written form-associated custom element with a shadow root, no library.
class ShadowFace extends PlainFace {
  constructor() {
    super()
    this.attachShadow({ mode: 'open' }).innerHTML = '<input type="text">'
    this.shadowRoot.querySelector('input').addEventListener('input', (e) => (this.value = e.target.value))
  }
}
customElements.define('shadow-face', ShadowFace)

// Build a tool from form.elements, which does list form-associated custom elements.
export function formToTool(form, { name, description }) {
  const properties = {}
  const required = []
  for (const el of form.elements) {
    const key = el.getAttribute('name')
    if (!key) continue
    const isToggle = el.localName === 'ae-switch' || el.localName === 'ae-checkbox' || el.type === 'checkbox'
    const prop = { type: isToggle ? 'boolean' : 'string' }
    const hint = el.getAttribute('toolparamdescription') ?? el.getAttribute('label')
    if (hint) prop.description = hint
    if (Array.isArray(el.options) && el.options.length) prop.enum = el.options.map((o) => o.value)
    properties[key] = prop
    if (el.hasAttribute('required')) required.push(key)
  }
  return {
    name,
    description,
    inputSchema: { type: 'object', properties, required },
    execute: async (input) => {
      for (const el of form.elements) {
        const key = el.getAttribute('name')
        if (!key || !(key in input)) continue
        if (typeof input[key] === 'boolean') el.checked = input[key]
        else el.value = input[key]
        await el.updateComplete
      }
      if (!form.reportValidity()) return { valid: false }
      return { valid: true, received: [...new FormData(form).entries()] }
    },
  }
}

const withTimeout = (promise, ms, label) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`TIMEOUT ${label} after ${ms}ms`)), ms)),
  ])

const attempt = async (label, fn) => {
  try {
    return { ok: true, value: await withTimeout(Promise.resolve().then(fn), 5000, label) }
  } catch (e) {
    return { ok: false, error: `${e?.name}: ${e?.message}` }
  }
}

const describeTool = (tool) => ({
  name: tool.name,
  description: tool.description,
  inputSchema: tool.inputSchema,
  inputSchemaType: typeof tool.inputSchema,
  outputSchema: tool.outputSchema,
  annotations: tool.annotations === undefined ? '<undefined>' : tool.annotations && { ...tool.annotations },
  constructorName: tool?.constructor?.name,
  jsonStringify: JSON.stringify(tool),
  spreadKeys: Object.keys({ ...tool }),
  hasWindow: 'window' in tool,
  hasSource: 'source' in tool,
})

const formState = (form) => ({
  formData: [...new FormData(form).entries()],
  controls: [...form.querySelectorAll('[name]')].map((el) => ({
    tag: el.localName,
    name: el.getAttribute('name'),
    value: el.value,
    checked: el.checked,
  })),
})

window.runSpike = async () => {
  const out = { userAgent: navigator.userAgent }
  out.presence = {
    documentModelContext: 'modelContext' in document,
    navigatorModelContext: 'modelContext' in navigator,
  }
  if (!out.presence.documentModelContext) return out
  const mc = document.modelContext
  out.methods = Object.fromEntries(
    ['registerTool', 'getTools', 'executeTool', 'waitForToolsUntil'].map((m) => [m, typeof mc[m]])
  )
  out.handlers = {
    ontoolchange: 'ontoolchange' in mc,
    ontoolactivated: 'ontoolactivated' in mc,
    ontoolcancel: 'ontoolcancel' in mc,
  }

  const events = []
  for (const type of ['toolchange', 'toolactivated', 'toolcancel']) {
    mc.addEventListener(type, (e) => events.push({ type, toolName: e.toolName }))
  }

  document.querySelector('#aether-form ae-select').options = PLAN_OPTIONS
  await customElements.whenDefined('ae-input')
  await Promise.all([...document.querySelectorAll('ae-input, ae-select, ae-switch')].map((el) => el.updateComplete))

  // 0. Controls for upgrade timing: where do the real controls live, and does
  // a form annotated after its custom elements are defined get a schema?
  out.shadowControls = [...document.querySelectorAll('#aether-form [name]')].map((el) => ({
    tag: el.localName,
    upgraded: el.matches(':defined'),
    inner: el.shadowRoot?.querySelector('input, select, button')?.localName ?? null,
  }))
  const lateForm = document.createElement('form')
  lateForm.id = 'late-aether-form'
  const lateInput = Object.assign(document.createElement('ae-input'), { name: 'email', type: 'email', required: true })
  const lateSelect = Object.assign(document.createElement('ae-select'), { name: 'plan', required: true })
  lateSelect.options = PLAN_OPTIONS
  const lateSwitch = Object.assign(document.createElement('ae-switch'), { name: 'newsletter' })
  for (const el of [lateInput, lateSelect, lateSwitch]) el.setAttribute('name', el.name)
  lateInput.setAttribute('required', '')
  lateForm.append(lateInput, lateSelect, lateSwitch)
  document.body.append(lateForm)
  await Promise.all([lateInput, lateSelect, lateSwitch].map((el) => el.updateComplete))
  lateForm.setAttribute('toolautosubmit', '')
  lateForm.setAttribute('tooldescription', 'Sign up with AetherUI controls, annotated after upgrade.')
  lateForm.setAttribute('toolname', 'late_aether_signup')
  await new Promise((r) => setTimeout(r, 100))
  out.lateForm = {
    elements: [...lateForm.elements].map((el) => el.localName),
    allDefined: [lateInput, lateSelect, lateSwitch].every((el) => el.matches(':defined')),
    schema: await attempt('late schema', async () =>
      (await mc.getTools()).find((t) => t.name === 'late_aether_signup')?.inputSchema ?? '<tool missing>'
    ),
  }
  const existing = document.querySelector('#aether-form')
  existing.removeAttribute('toolname')
  await new Promise((r) => setTimeout(r, 100))
  out.reannotate = {
    toolsWhileRemoved: await attempt('getTools', async () => (await mc.getTools()).map((t) => t.name)),
  }
  existing.setAttribute('toolname', 'aether_signup')
  await new Promise((r) => setTimeout(r, 100))
  out.reannotate.schemaAfterReadd = await attempt('readd schema', async () =>
    (await mc.getTools()).find((t) => t.name === 'aether_signup')?.inputSchema ?? '<tool missing>'
  )
  out.twoAttrSchema = await attempt('two attr schema', async () =>
    (await mc.getTools()).find((t) => t.name === 'native_two_attr')?.inputSchema ?? '<tool missing>'
  )

  // 1. What do the two declarative forms look like as tools?
  out.declarativeTools = await attempt('getTools', async () => (await mc.getTools()).map(describeTool))

  // 2. Execute each declarative tool with the same arguments.
  const submissions = []
  for (const form of document.querySelectorAll('form')) {
    form.addEventListener('submit', (e) => {
      const record = { form: form.id, agentInvoked: e.agentInvoked, hasRespondWith: typeof e.respondWith }
      submissions.push(record)
      e.preventDefault()
      if (typeof e.respondWith === 'function') {
        e.respondWith(Promise.resolve({ received: [...new FormData(form).entries()] }))
      }
    })
  }
  const args = { email: 'ada@example.com', plan: 'pro', newsletter: true }
  out.declarativeRuns = {}
  for (const name of ['native_signup', 'aether_signup', 'late_aether_signup']) {
    const form = document.querySelector(`form[toolname="${name}"]`)
    const run = {}
    run.result = await attempt(`executeTool ${name}`, async () => {
      const tool = (await mc.getTools()).find((t) => t.name === name)
      if (!tool) throw new Error('tool not found in getTools()')
      return mc.executeTool(tool, args)
    })
    run.after = formState(form)
    out.declarativeRuns[name] = run
  }
  out.submissions = submissions

  // 2b. The AetherUI form tool with no arguments, and form.elements for comparison.
  const aetherForm = document.querySelector('#aether-form')
  out.aetherFormElements = [...aetherForm.elements].map((el) => ({ tag: el.localName, name: el.getAttribute('name') }))
  out.aetherEmptyArgs = {}
  aetherForm.querySelector('ae-input').value = 'grace@example.com'
  await aetherForm.querySelector('ae-input').updateComplete
  out.aetherEmptyArgs.result = await attempt('executeTool aether_signup {}', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'aether_signup')
    return mc.executeTool(tool, {})
  })
  out.aetherEmptyArgs.after = formState(aetherForm)
  aetherForm.querySelector('ae-input').value = ''

  // 2c. Slotted native input and shadow-root native input.
  out.slotted = {}
  out.slotted.described = await attempt('describe slotted', async () =>
    describeTool((await mc.getTools()).find((t) => t.name === 'slotted_signup'))
  )
  out.slotted.result = await attempt('executeTool slotted_signup', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'slotted_signup')
    return mc.executeTool(tool, { email: 'ada@example.com' })
  })

  // 2d. Imperative replacement built from form.elements.
  out.formToTool = {}
  const bridge = new AbortController()
  const bridged = formToTool(aetherForm, {
    name: 'aether_signup_bridged',
    description: 'Sign up with AetherUI controls.',
  })
  const registering = document.modelContext.registerTool(bridged, { signal: bridge.signal })
  out.formToTool.registration = await attempt('register bridged', () => registering)
  out.formToTool.schema = bridged.inputSchema
  out.formToTool.result = await attempt('executeTool aether_signup_bridged', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'aether_signup_bridged')
    return mc.executeTool(tool, args)
  })
  out.formToTool.after = formState(aetherForm)
  out.formToTool.invalid = await attempt('executeTool bridged invalid', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'aether_signup_bridged')
    return mc.executeTool(tool, { email: 'not-an-email', plan: 'pro', newsletter: false })
  })

  // 2e. With the bridge registered, strip the declarative attributes from the form.
  for (const attr of ['toolname', 'tooldescription', 'toolautosubmit']) aetherForm.removeAttribute(attr)
  await new Promise((r) => setTimeout(r, 100))
  out.stripped = {
    tools: await attempt('getTools', async () => (await mc.getTools()).map((t) => t.name)),
    result: await attempt('executeTool bridged after strip', async () => {
      const tool = (await mc.getTools()).find((t) => t.name === 'aether_signup_bridged')
      return mc.executeTool(tool, args)
    }),
  }
  aetherForm.setAttribute('toolautosubmit', '')
  aetherForm.setAttribute('tooldescription', 'Sign up with AetherUI controls.')
  aetherForm.setAttribute('toolname', 'aether_signup')
  await new Promise((r) => setTimeout(r, 100))
  bridge.abort()

  // 3. Imperative tool owned by a component, with connect / disconnect.
  const panels = document.querySelector('#panels')
  const first = document.createElement('profile-panel')
  panels.append(first)
  out.imperative = {}
  out.imperative.firstRegistration = await first.registration
  out.imperative.toolsAfterConnect = await attempt('getTools', async () => (await mc.getTools()).map((t) => t.name))
  out.imperative.described = await attempt('describe', async () =>
    describeTool((await mc.getTools()).find((t) => t.name === 'set_display_name'))
  )
  out.imperative.execute = await attempt('executeTool set_display_name', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'set_display_name')
    return mc.executeTool(tool, { displayName: 'Ada' })
  })
  out.imperative.inputValueAfter = first.querySelector('ae-input').value

  // 4. Second instance of the same component: same tool name.
  const second = document.createElement('profile-panel')
  panels.append(second)
  out.imperative.secondRegistration = await second.registration
  second.remove()

  // 5. Disconnect unregisters.
  first.remove()
  await new Promise((r) => setTimeout(r, 100))
  out.imperative.toolsAfterDisconnect = await attempt('getTools', async () => (await mc.getTools()).map((t) => t.name))

  // 6. outputSchema: does a mismatched return value fail?
  out.outputSchema = {}
  const controller = new AbortController()
  out.outputSchema.registration = await attempt('register mismatch tool', () =>
    mc.registerTool(
      {
        name: 'get_temperature',
        description: 'Returns a temperature reading.',
        inputSchema: { type: 'object', properties: {} },
        outputSchema: {
          type: 'object',
          properties: { temperature: { type: 'number' } },
          required: ['temperature'],
        },
        execute: async () => ({ temperature: 'warm' }),
      },
      { signal: controller.signal }
    )
  )
  out.outputSchema.described = await attempt('describe', async () =>
    describeTool((await mc.getTools()).find((t) => t.name === 'get_temperature'))
  )
  out.outputSchema.execute = await attempt('executeTool get_temperature', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'get_temperature')
    return mc.executeTool(tool, {})
  })
  controller.abort()

  // 7. waitForToolsUntil, if present.
  out.waitForToolsUntil = await attempt('waitForToolsUntil', async () => {
    if (typeof mc.waitForToolsUntil !== 'function') return '<not a function>'
    const r = mc.waitForToolsUntil(new Promise((res) => setTimeout(res, 50)))
    return { returned: r === undefined ? '<undefined>' : Object.prototype.toString.call(r) }
  })

  // 7a. Control: an argument the schema does not list, on the native form.
  out.unknownKey = await attempt('executeTool native_signup unknown key', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'native_signup')
    return mc.executeTool(tool, { ...args, foo: 'bar' })
  })

  // 7b. Form-associated custom elements without AetherUI: one with no shadow
  // root, one with a shadow root, and a native input as the positive control.
  const faceForm = document.createElement('form')
  faceForm.id = 'face-form'
  const control = Object.assign(document.createElement('input'), { name: 'control', type: 'text' })
  const plain = document.createElement('plain-face')
  plain.setAttribute('name', 'email')
  plain.setAttribute('required', '')
  plain.setAttribute('toolparamdescription', 'Email address to register.')
  const shadowed = document.createElement('shadow-face')
  shadowed.setAttribute('name', 'nickname')
  faceForm.append(control, plain, shadowed)
  document.body.append(faceForm)
  const faceSubmissions = []
  faceForm.addEventListener('submit', (e) => {
    faceSubmissions.push({ agentInvoked: e.agentInvoked })
    e.preventDefault()
    if (typeof e.respondWith === 'function') {
      e.respondWith(Promise.resolve({ received: [...new FormData(faceForm).entries()] }))
    }
  })
  faceForm.setAttribute('toolautosubmit', '')
  faceForm.setAttribute('tooldescription', 'Sign up with hand-written form-associated custom elements.')
  faceForm.setAttribute('toolname', 'face_signup')
  await new Promise((r) => setTimeout(r, 100))
  const faceSnapshot = () => ({
    formData: [...new FormData(faceForm).entries()],
    values: { control: control.value, email: plain.value, nickname: shadowed.value },
  })
  out.face = {
    elements: [...faceForm.elements].map((el) => ({ tag: el.localName, name: el.getAttribute('name') })),
    hasShadowRoot: { 'plain-face': plain.shadowRoot !== null, 'shadow-face': shadowed.shadowRoot !== null },
    schema: await attempt('face schema', async () =>
      (await mc.getTools()).find((t) => t.name === 'face_signup')?.inputSchema ?? '<tool missing>'
    ),
  }
  out.face.controlOnly = await attempt('executeTool face_signup control only', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'face_signup')
    return mc.executeTool(tool, { control: 'ok' })
  })
  out.face.afterControlOnly = faceSnapshot()
  out.face.allArgs = await attempt('executeTool face_signup all args', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'face_signup')
    return mc.executeTool(tool, { control: 'ok', email: 'ada@example.com', nickname: 'ada' })
  })
  out.face.afterAllArgs = faceSnapshot()
  out.face.plainOnly = await attempt('executeTool face_signup plain-face arg', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'face_signup')
    return mc.executeTool(tool, { control: 'ok', email: 'ada@example.com' })
  })
  out.face.shadowOnly = await attempt('executeTool face_signup shadow-face arg', async () => {
    const tool = (await mc.getTools()).find((t) => t.name === 'face_signup')
    return mc.executeTool(tool, { control: 'ok', nickname: 'ada' })
  })
  out.face.submissions = faceSubmissions
  faceForm.remove()
  await new Promise((r) => setTimeout(r, 100))

  // 8. Last, because it may never settle: a declarative tool without toolautosubmit.
  const twoAttrForm = document.querySelector('#native-two-attr')
  out.twoAttrRun = {
    result: await attempt('executeTool native_two_attr', async () => {
      const tool = (await mc.getTools()).find((t) => t.name === 'native_two_attr')
      return mc.executeTool(tool, { email: 'ada@example.com' })
    }),
    after: formState(twoAttrForm),
  }

  await new Promise((r) => setTimeout(r, 100))
  out.events = events
  return out
}
