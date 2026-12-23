import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../src/params.js'

const rows = () => [
  { id: 'relief', type: 'range', min: 0, max: 100, value: 50, random: [30, 60] },
  { id: 'water', type: 'range', min: 0, max: 100, value: 24, legacy: 38 },
  { id: 'biome', type: 'select', value: 'alpine', options: [['alpine', ''], ['desert', '']], random: ['desert'] },
  { id: 'curve', type: 'select', value: 0, options: [[0, ''], [1, '']] },
  { id: 'iso', type: 'toggle', value: false },
  { id: 'age', type: 'range', min: 0, max: 100, value: 45, legacy: 0 },
  { id: 'res', type: 'range', min: 25, max: 100, value: 50, local: true },
  { id: 'shot', type: 'action' },
]

test('values are forced into their domain, or refused', () => {
  const s = createStore(rows())
  s.set('relief', 1e9)
  assert.equal(s.values.relief, 100)
  s.set('relief', 'NaN')
  s.set('relief', '')
  assert.equal(s.values.relief, 100)
  s.set('biome', 'atlantis')
  assert.equal(s.values.biome, 'alpine')
  s.set('curve', '1')
  assert.strictEqual(s.values.curve, 1, 'selects keep the type of their option')
})

test('listeners hear changes, and only changes', () => {
  const s = createStore(rows()), heard = []
  s.on(['relief', 'iso'], (v, id) => heard.push([id, v]))
  s.set('relief', 50)
  s.set('relief', 60)
  s.toggle('iso')
  assert.deepEqual(heard, [['relief', 60], ['iso', true]])
  assert.throws(() => s.on('typo', () => {}))
})

test('a permalink holds only what differs, and survives the round trip', () => {
  const a = createStore(rows()), b = createStore(rows())
  assert.equal(a.serialise(), '')
  a.set('biome', 'desert')
  a.set('iso', true)
  a.set('res', 80)
  assert.equal(a.serialise(), 'biome=desert&iso=1')
  b.deserialise('#' + a.serialise())
  assert.equal(b.values.biome, 'desert')
  assert.equal(b.values.iso, true)
  assert.equal(b.values.res, 50, 'local settings stay on their own machine')
})

test('extras travel with the link', () => {
  const a = createStore(rows()), b = createStore(rows())
  let got = null
  a.extra('cam', () => '1,2,3', () => {})
  b.extra('cam', () => null, v => { got = v })
  b.deserialise(a.serialise())
  assert.equal(got, '1,2,3')
})

test('links made by the original site still open', () => {
  const s = createStore(rows())
  // relief, water, fog, tod, biome, weather, curve ... iso is the 18th
  s.deserialise('#80,12,22,42,desert,fog,1,55,60,50,0,72,90,50,20,1,0,1,1')
  assert.equal(s.values.relief, 80)
  assert.equal(s.values.water, 12)
  assert.equal(s.values.biome, 'desert')
  assert.equal(s.values.curve, 1)
  assert.equal(s.values.iso, true)
  assert.equal(s.values.age, 0, 'and look as they did: nothing had been eroded yet')
})

test('a mangled link does no harm', () => {
  for (const junk of ['#%', '#=', '#&&&', '#relief', '#relief=%E0%A4%A', '#,,,,', '#biome=<script>', '#__proto__=1']) {
    const s = createStore(rows())
    s.deserialise(junk)
    assert.ok(s.values.relief >= 0 && s.values.relief <= 100, junk)
    assert.equal(s.values.biome, 'alpine', junk)
  }
})

test('the dice only touch what they may', () => {
  const s = createStore(rows())
  s.randomise(() => 0.5)
  assert.equal(s.values.relief, 45)
  assert.equal(s.values.biome, 'desert')
  assert.equal(s.values.water, 24)
})
