import { expect, test } from '@playwright/test'
import { expectValue, focus, load, MOD } from './helpers'

test.beforeEach(async ({ page }) => load(page))

test('a file of a million lines (~50 MB): opened, scrolled, edited at both ends', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const opened = await page.evaluate(() => {
    const text = Array.from({ length: 1_000_000 }, (_, i) => `line ${i} ${'x'.repeat(40)}`).join(
      '\n',
    )
    const start = performance.now()
    ;(window as unknown as { make(o: object): void }).make({ value: text })
    return { ms: performance.now() - start, length: text.length }
  })
  expect(opened.length).toBeGreaterThan(50_000_000)
  expect(opened.ms).toBeLessThan(5000)
  expect(await page.locator('#host .dsk-code-editor__lines > *').count()).toBeLessThan(150)

  await focus(page)
  await page.keyboard.press(`${MOD}+End`)
  await page.keyboard.type('END')
  await expect(
    page.locator('#host .dsk-code-editor__gutter-lines > .dsk-code-editor__line--active'),
  ).toHaveText('1000000')
  // Taller than a browser lets an element be: the scroll is scaled, a click still lands on its line.
  await page
    .locator('#host .dsk-code-editor__lines > .dsk-code-editor__line', { hasText: 'line 999998 ' })
    .click({ position: { x: 2, y: 5 } })
  await page.keyboard.type('>')
  await page.keyboard.press(`${MOD}+Home`)
  const typed = await page.evaluate(async () => {
    const ed = (
      window as unknown as {
        ed: { dispatch(s: object): void; state: { selection: { main: { head: number } } } }
      }
    ).ed
    const start = performance.now()
    for (let i = 0; i < 50; i++) {
      const pos = ed.state.selection.main.head
      ed.dispatch({
        changes: { from: pos, to: pos, insert: 'a' },
        selection: (
          window as unknown as { api: { Selection: { single(n: number): object } } }
        ).api.Selection.single(pos + 1),
        userEvent: 'input.type',
      })
    }
    return (performance.now() - start) / 50
  })
  // A key on the first line of the file costs well under a frame.
  expect(typed).toBeLessThan(16)
  const ends = await page.evaluate(() => {
    const v = (window as unknown as { ed: { value: string } }).ed.value
    return [v.slice(0, 52), v.slice(-12)]
  })
  expect(ends).toEqual(['a'.repeat(50) + 'li', 'xxxxxxxxxEND'])
  const marked = await page.evaluate(() =>
    (
      window as unknown as { ed: { state: { doc: { lineText(i: number): string } } } }
    ).ed.state.doc.lineText(999_998),
  )
  expect(marked.startsWith('>line 999998 ')).toBe(true)
})

test('a long line is drawn around the columns in view', async ({ page }) => {
  await page.evaluate(() =>
    (window as unknown as { make(o: object): void }).make({
      value: 'short\n' + 'y'.repeat(200_000) + 'Z',
    }),
  )
  await focus(page)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  const drawn = await page
    .locator('#host .dsk-code-editor__lines > .dsk-code-editor__line')
    .nth(1)
    .textContent()
  expect(drawn!.length).toBeLessThan(20_000)
  expect(drawn!.endsWith('Z!')).toBe(true)
  await expectValue(page, 'short\n' + 'y'.repeat(200_000) + 'Z!')
})

test('scrolling draws the lines in view, numbers beside them', async ({ page }) => {
  await page.evaluate(() =>
    (window as unknown as { make(o: object): void }).make({
      value: Array.from({ length: 5000 }, (_, i) => `row ${i + 1}`).join('\n'),
    }),
  )
  await page.locator('#host .dsk-code-editor').evaluate((e) => (e.scrollTop = 20 * 3000))
  await expect(page.locator('#host .dsk-code-editor__lines')).toContainText('row 3001')
  const first = await page
    .locator('#host .dsk-code-editor__lines > .dsk-code-editor__line')
    .first()
    .textContent()
  const number = await page
    .locator('#host .dsk-code-editor__gutter-lines > .dsk-code-editor__line')
    .first()
    .textContent()
  expect(first).toBe(`row ${number}`)
})

test('highlighted, 100 000 lines: a key in the middle costs well under a frame', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const ms = await page.evaluate(async () => {
    const w = window as unknown as {
      make(o: object): void
      ed: {
        dispatch(s: object): void
        state: { selection: { main: { head: number } }; doc: { lineStart(i: number): number } }
        setSelection(n: number): void
      }
      api: { Selection: { single(n: number): object } }
    }
    const text = Array.from(
      { length: 100_000 },
      (_, i) => `  const value${i} = compute("text ${i}", ${i}) // a note`,
    ).join('\n')
    w.make({ value: text, language: 'javascript' })
    const middle = w.ed.state.doc.lineStart(50_000) + 10
    w.ed.setSelection(middle)
    // The best of a few rounds: a shared CI runner stalls a round now and then,
    // and a stall says nothing about what one key costs.
    let best = Infinity
    for (let round = 0; round < 3; round++) {
      const start = performance.now()
      for (let i = 0; i < 50; i++) {
        const pos = w.ed.state.selection.main.head
        w.ed.dispatch({
          changes: { from: pos, to: pos, insert: i % 10 === 0 ? '"' : 'a' },
          selection: w.api.Selection.single(pos + 1),
          userEvent: 'input.type',
        })
      }
      best = Math.min(best, (performance.now() - start) / 50)
    }
    return best
  })
  expect(ms).toBeLessThan(16)
})
