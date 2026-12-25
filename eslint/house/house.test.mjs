// Run with: node --test eslint/house/house.test.mjs
// Test code is plain JS plus JSX, so the default parser is enough.
import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { Linter, RuleTester } from "eslint"

import { plugin } from "./index.mjs"

RuleTester.describe = describe
RuleTester.it = it
RuleTester.itOnly = it.only

const tester = new RuleTester({
  languageOptions: {
    parserOptions: { ecmaFeatures: { jsx: true } },
    sourceType: "module",
  },
})

const run = (name, valid, invalid) =>
  tester.run(name, plugin.rules[name], { valid, invalid })
const bad = (code, n = 1) => ({ code, errors: n })

run(
  "no-eyebrow-caps",
  [
    `const a = <p className="text-sm font-medium text-muted-foreground" />`,
    `const a = <abbr className="uppercase" />`,
    `const a = <p className="tracking-wide text-sm" />`,
    `const a = <p className="uppercase tracking-tight" />`,
    `const a = <p className="uppercase tracking-[-0.02em]" />`,
    `const a = cn("uppercase", "tracking-tight")`,
    `const s = { textTransform: "uppercase" }`,
    `const s = { textTransform: "uppercase", letterSpacing: 0 }`,
  ],
  [
    bad(
      `const a = <p className="text-xs font-medium tracking-wide uppercase" />`
    ),
    bad(`const a = <p className="uppercase tracking-widest" />`),
    bad(`const a = <p className="md:uppercase md:tracking-wider" />`),
    bad(`const a = <p className="uppercase tracking-[0.08em]" />`),
    bad(
      `const a = <p className={cn("text-xs", "uppercase", cond && "tracking-wide")} />`
    ),
    bad("const a = `uppercase ${x} tracking-wide`"),
    bad(`const s = { textTransform: "uppercase", letterSpacing: "0.1em" }`),
  ]
)

run(
  "min-input-font-size",
  [
    `const a = <input className="text-[17px]" />`,
    `const a = <input className="text-lg md:text-xl" />`,
    `const a = <Input className="text-[1.0625rem]" />`,
    `const a = <input type="checkbox" className="text-sm" />`,
    `const a = <p className="text-sm" />`,
    `const a = <input style={{ fontSize: 17 }} />`,
    `const a = <input className="text-muted-foreground" />`,
  ],
  [
    bad(`const a = <input className="text-sm" />`),
    bad(`const a = <Input className={cn("w-full", "text-base md:text-sm")} />`),
    bad(`const a = <textarea className="text-[16px]" />`),
    bad(`const a = <Textarea className="text-[1rem]" />`),
    bad(`const a = <input className="text-xs/6" />`),
    bad(`const a = <input style={{ fontSize: 14 }} />`),
  ]
)

run(
  "no-placeholder-text",
  [
    `const a = <input aria-label="Name" />`,
    `const a = <input placeholder="" />`,
    `const a = <input placeholder=" " />`,
    `const a = <input placeholder={undefined} />`,
  ],
  [
    bad(`const a = <input placeholder="Search" />`),
    bad(`const a = <Input placeholder={"Type here"} />`),
    bad("const a = <Input placeholder={`Type here`} />"),
  ]
)

run(
  "no-hardcoded-hex-class",
  [
    `const a = <div className="bg-primary text-[0.8rem] border-border/60" />`,
    `const a = <div className="bg-[var(--x)]" />`,
  ],
  [
    bad(`const a = <div className="bg-[#ff0000]" />`),
    bad(`const a = <div className="md:text-[#333]/50" />`),
    bad(`const a = <div className="hover:border-[#abcdef12]" />`),
  ]
)

run(
  "no-dash-in-copy",
  [
    `const a = <p>Open the map, then pick a line.</p>`,
    `const a = <p>2020–2024</p>`,
    `const a = <p>well-known</p>`,
    `const a = <img alt="A quiet street" />`,
  ],
  [
    bad(`const a = <p>Open the map — then pick a line.</p>`),
    bad(`const a = <p>Open the map – then pick a line.</p>`),
    bad(`const a = <img alt="A street — at night" />`),
  ]
)

run(
  "no-stroke-opacity",
  [
    `const a = <path stroke="currentColor" />`,
    `const a = <path stroke="#ffffff" />`,
    `const a = <path stroke="transparent" strokeWidth={12} />`,
    `const a = <path stroke="rgba(0, 0, 0, 0)" />`,
    `const a = <path strokeOpacity={1} />`,
    `const a = <svg className="opacity-50"><path stroke="currentColor" /></svg>`,
    `const a = <path className="stroke-white stroke-2" />`,
    `const a = <path className="stroke-black/100" />`,
    `const s = { stroke: "#000", strokeOpacity: 1 }`,
  ],
  [
    bad(`const a = <path strokeOpacity={0.5} />`),
    bad(`const a = <path stroke-opacity="0.4" />`),
    bad(`const a = <path strokeOpacity={on ? 1 : 0.48} />`),
    bad(`const a = <path stroke="#00000080" />`),
    bad(`const a = <path stroke="#0008" />`),
    bad(`const a = <path stroke="rgba(0, 0, 0, 0.5)" />`),
    bad(`const a = <path stroke="oklch(0.6 0.1 250 / 40%)" />`),
    bad(`const a = <path stroke={on ? "currentColor" : "rgb(0 0 0 / 0.3)"} />`),
    bad(`const a = <path className="stroke-white/50" />`),
    bad(`const a = <path className={cn("stroke-2", "stroke-primary/40")} />`),
    bad(`const a = <path className="stroke-[oklch(0.5_0.1_20/0.5)]" />`),
    bad(`const s = { strokeOpacity: 0.6 }`),
  ]
)

run(
  "stroke-width-token",
  [
    `const a = <path strokeWidth={ICON_STROKE} />`,
    `const a = <path strokeWidth={props.strokeWidth} />`,
    `const a = <path strokeWidth={0} />`,
    `const a = <path className="stroke-2" />`,
    `const a = <path strokeWidth={on ? STROKE.bold : STROKE.regular} />`,
    `const s = { strokeWidth: width }`,
  ],
  [
    bad(`const a = <path strokeWidth={2} />`),
    bad(`const a = <path strokeWidth="1.5" />`),
    bad(`const a = <path stroke-width="3" />`),
    bad(`const a = <path strokeWidth={on ? 5 : 2.5} />`),
    bad(`const a = <Icon strokeWidth={2.25} />`),
    bad(`const a = <path className="stroke-[1.5px]" />`),
    bad(`const s = { strokeWidth: 4 }`),
  ]
)

describe("baseline", () => {
  const baselined = new RuleTester({
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      sourceType: "module",
    },
    settings: {
      houseBaseline: { "fixture.jsx": { "house/stroke-width-token": 1 } },
    },
  })
  baselined.run("stroke-width-token", plugin.rules["stroke-width-token"], {
    valid: [
      { code: `const a = <path strokeWidth={2} />`, filename: "fixture.jsx" },
    ],
    invalid: [
      {
        code: `const a = <><path strokeWidth={2} /><path strokeWidth={3} /></>`,
        filename: "fixture.jsx",
        errors: 2,
      },
      {
        code: `const a = <path strokeWidth={W} />`,
        filename: "fixture.jsx",
        errors: 1,
      },
    ],
  })
})

// Every house rule must tell the author how to fix what it reports. One
// fixture per rule: a rule added without a fixture here fails this test.
describe("messages state the fix", () => {
  const fixtures = {
    "no-eyebrow-caps": `const a = <p className="uppercase tracking-widest" />`,
    "min-input-font-size": `const a = <input className="text-sm" />`,
    "no-placeholder-text": `const a = <input placeholder="Search" />`,
    "no-hardcoded-hex-class": `const a = <p className="bg-[#fff]" />`,
    "no-dash-in-copy": `const a = <p>Late \u2014 again</p>`,
    "no-stroke-opacity": `const a = <path className="stroke-black/50" />`,
    "stroke-width-token": `const a = <path strokeWidth={2.5} />`,
  }

  const linter = new Linter()
  const messagesFor = (name, code) =>
    linter.verify(
      code,
      [
        {
          files: ["**/*.jsx"],
          plugins: { house: plugin },
          languageOptions: {
            parserOptions: { ecmaFeatures: { jsx: true } },
            sourceType: "module",
          },
          rules: { [`house/${name}`]: "error" },
        },
      ],
      { filename: "fixture.jsx" }
    )

  it("has a fixture for every rule", () => {
    assert.deepEqual(Object.keys(fixtures).sort(), Object.keys(plugin.rules).sort())
  })

  for (const [name, code] of Object.entries(fixtures)) {
    it(name, () => {
      const reported = messagesFor(name, code)
      assert.ok(reported.length > 0, `Fix: make the ${name} fixture trigger the rule.`)
      for (const { message } of reported) {
        assert.match(
          message,
          /Fix: \S+( \S+){5,}/,
          `Fix: add "Fix: <what to change>" to the ${name} message.`
        )
      }
    })
  }
})
