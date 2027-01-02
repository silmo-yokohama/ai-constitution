import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkChange, checkFiles, section } from './check.mjs'

const law = '# 基本法\n\n## 基本法第1条 あ\n\n本文\n\n## 基本法第2条 い\n\n本文\n'
const governance = '# 運用法\n\n## 運用法第2条 順番\n\n順\n\n## 運用法第3条 変え方\n\n変\n\n## 運用法第4条 今の頼み\n\n今\n'
const before = {
  'ENTRYPOINT.md': '[01-constitution/stance.md](x)\n[01-constitution/prohibitions.md](x)\n[01-constitution/governance.md](x)\n\n## 重み\n\n表\n',
  '01-constitution/stance.md': law,
  '01-constitution/prohibitions.md': '# 必須法\n\n## 必須法第1条 う\n\n本文\n',
  '01-constitution/governance.md': governance,
}
const change = (edit, { title = 'feat: 足す', body = '', changed = ['01-constitution/stance.md'] } = {}) =>
  checkChange({ before, after: { ...before, ...edit }, changed, title, body })

test('今の形は通る', () => assert.deepEqual(checkFiles(before), []))
test('AI が聞かずに足せる変更は、OK の行がなくても通る', () => {
  assert.deepEqual(change({ '01-constitution/stance.md': law.replace('本文', '本文と追記') }), [])
  assert.deepEqual(change({ '01-constitution/governance.md': governance.replace('今\n', '今と追記\n') }), [])
})
test('必須法、運用法第3条、重み、検査、大きい版は、OK の行がないと止まる', () => {
  const edits = [
    [{ '01-constitution/prohibitions.md': '# 必須法\n\n## 必須法第1条 う\n\n追記\n' }],
    [{ '01-constitution/governance.md': governance.replace('変\n', '変と追記\n') }],
    [{ 'ENTRYPOINT.md': before['ENTRYPOINT.md'].replace('表\n', '別の表\n') }],
    [{}, { changed: ['scripts/check.mjs'] }],
    [{}, { changed: ['.github/workflows/check.yml'] }],
    [{}, { title: 'feat!: ゆるめる' }],
  ]
  for (const [edit, option = {}] of edits) {
    assert.equal(change(edit, option).length, 1)
    assert.deepEqual(change(edit, { ...option, body: '前\n清水さんのOK: 2027-01-02、変え方について\n後' }), [])
    for (const line of ['清水さんのOK:', '清水さんのOK: なし', '清水さんのOK: 要らない']) assert.equal(change(edit, { ...option, body: line }).length, 1)
  }
})
test('条を消すときは、大きい版の題と OK の行が要る', () => {
  const edit = { '01-constitution/stance.md': '# 基本法\n\n## 基本法第1条 あ\n\n本文\n' }
  assert.equal(change(edit).length, 2)
  assert.deepEqual(change(edit, { title: 'feat!: やめる', body: '清水さんのOK: 2027-01-02、第2条について' }), [])
})
test('題の頭がないと止まる', () => assert.equal(change({}, { title: '直す' }).length, 1))
test('長すぎる入口、表にない文書、番号の乱れ、金額を見つける', () => {
  assert.equal(checkFiles({ ...before, 'ENTRYPOINT.md': before['ENTRYPOINT.md'] + 'あ'.repeat(2000) }).length, 1)
  assert.equal(checkFiles({ ...before, '02-protocols/new.md': '新' }).length, 1)
  assert.equal(checkFiles({ ...before, '01-constitution/stance.md': law.replace('第2条', '第1条') }).length, 1)
  assert.equal(checkFiles({ ...before, 'amendments/a.md': '月に1,000円かかる' }).length, 1)
})
test('次の見出しの手前までを取り出す', () => assert.equal(section(governance, '## 運用法第3条'), '## 運用法第3条 変え方\n\n変'))
