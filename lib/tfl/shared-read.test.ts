import assert from "node:assert/strict"
import { test } from "node:test"
import { sharedRead } from "./shared-read"

test("callers while a read is out share it, and a later caller reads afresh", async () => {
  let calls = 0
  const read = () => new Promise<number>((done) => setTimeout(() => done(++calls), 5))
  const [a, b] = await Promise.all([sharedRead("k", read), sharedRead("k", read)])
  assert.equal(a, 1)
  assert.equal(b, 1)
  assert.equal(await sharedRead("k", read), 2)
})

test("a read that throws is tried once more", async () => {
  let calls = 0
  const read = async () => {
    calls += 1
    if (calls === 1) throw new Error("Failed to find Server Action")
    return "docks"
  }
  assert.equal(await sharedRead("retry", read), "docks")
  assert.equal(calls, 2)
})
