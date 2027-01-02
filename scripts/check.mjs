// 仕様: 01-constitution/governance.md の運用法第3条
// AI が約束を自分で直せる範囲を、プルリクエストごとに確かめる。Node の標準だけで動かす
// 手元で見るとき: node scripts/check.mjs
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// 入口は、先頭の 6,000 バイトだけを読む道具があるので超えない
export const ENTRY_LIMIT = 6000
// 仕事の前に読む文の合計。足すときに古い文をまとめるよう、上限を置く
export const TOTAL_LIMIT = 30000

const DIRS = ['01-constitution', '02-protocols', '03-personas']
const PROHIBITIONS = '01-constitution/prohibitions.md'
const GOVERNANCE = '01-constitution/governance.md'
const ENTRY = 'ENTRYPOINT.md'
const TITLE = /^(feat|fix|docs|chore)(\([^)]+\))?!?: \S/
const OK_LINE = /^清水さんのOK: *(?!なし|要らない|不要)\S.*$/m
const MONEY = /[0-9０-９][0-9０-９,，.]*(万|億)?(円|ドル)/

/** 「## 基本法第1条 題」の番号を、法の名前と一緒に取り出す */
export function articles(text) {
  return [...text.matchAll(/^## (\S+?)第(\d+)条/gm)].map((m) => `${m[1]}第${m[2]}条`)
}

/** 見出しから次の見出しまでを取り出す */
export function section(text, heading) {
  const lines = text.split('\n')
  const start = lines.findIndex((line) => line.startsWith(heading))
  if (start < 0) return ''
  const rest = lines.slice(start + 1).findIndex((line) => line.startsWith('## '))
  return lines.slice(start, rest < 0 ? undefined : start + 1 + rest).join('\n').trim()
}

/** いまの文だけで分かること。files は { 場所: 中身 } */
export function checkFiles(files) {
  const errors = []
  const entry = files[ENTRY] ?? ''
  const size = Buffer.byteLength(entry)
  if (size > ENTRY_LIMIT) errors.push(`入口が ${size} バイトある。${ENTRY_LIMIT} バイトまでに縮める`)

  const docs = Object.keys(files).filter((path) => DIRS.some((dir) => path.startsWith(`${dir}/`)))
  for (const path of docs) if (!entry.includes(`[${path}]`)) errors.push(`${path} が入口の表にない`)
  for (const [, path] of entry.matchAll(/\[(0\d-[^\]]+\.md)\]/g)) {
    if (!(path in files)) errors.push(`入口の表にある ${path} がない`)
  }

  const total = docs.reduce((sum, path) => sum + Buffer.byteLength(files[path]), 0)
  if (total > TOTAL_LIMIT) errors.push(`約束の合計が ${total} バイトある。古い文をまとめて ${TOTAL_LIMIT} バイトまでに縮める`)

  for (const path of docs) {
    const numbers = articles(files[path]).map((name) => Number(name.match(/\d+/)[0]))
    if (numbers.some((n, i) => i > 0 && n <= numbers[i - 1])) errors.push(`${path} の条の番号が、小さい順に並んでいない`)
  }
  for (const [path, text] of Object.entries(files)) {
    const money = text.match(MONEY)
    if (money) errors.push(`${path} に金額がある: ${money[0]}`)
  }
  return errors
}

/** 変える前と比べて分かること。before と after は { 場所: 中身 }、changed は変わった場所 */
export function checkChange({ before, after, changed, title, body }) {
  const errors = []
  if (!TITLE.test(title)) errors.push('題の頭を feat!: feat: fix: docs: chore: のどれかにする。版の上げ方が決まらない')

  const gone = [PROHIBITIONS, GOVERNANCE, '01-constitution/stance.md'].flatMap((path) => {
    const left = articles(after[path] ?? '')
    return articles(before[path] ?? '').filter((name) => !left.includes(name))
  })
  if (gone.length > 0 && !/^\w+(\([^)]+\))?!:/.test(title)) errors.push(`${gone.join('、')} が消える。題の頭に ! を付けて大きい版にする`)

  const why = []
  if (gone.length > 0) why.push('条を消す')
  if ((before[PROHIBITIONS] ?? '') !== (after[PROHIBITIONS] ?? '')) why.push('必須法')
  const rule = '## 運用法第3条'
  if (section(before[GOVERNANCE] ?? '', rule) !== section(after[GOVERNANCE] ?? '', rule)) why.push('運用法第3条')
  if (section(before[ENTRY] ?? '', '## 重み') !== section(after[ENTRY] ?? '', '## 重み')) why.push('入口の重みの表')
  if (changed.some((path) => path.startsWith('.github/') || path.startsWith('scripts/'))) why.push('自動の検査')
  if (/^\w+(\([^)]+\))?!:/.test(title)) why.push('大きい版（ゆるめる、やめる）')
  if (why.length > 0 && !OK_LINE.test(body)) {
    errors.push(`清水さんが決める変更が入っている（${why.join('、')}）。OK をもらい、本文に「清水さんのOK: いつ、何について」の行を書く。台詞は写さない`)
  }
  return errors
}

function readHead(root) {
  const files = { [ENTRY]: readFileSync(join(root, ENTRY), 'utf8') }
  for (const dir of [...DIRS, 'amendments']) {
    if (!existsSync(join(root, dir))) continue
    for (const name of readdirSync(join(root, dir))) {
      if (name.endsWith('.md')) files[`${dir}/${name}`] = readFileSync(join(root, dir, name), 'utf8')
    }
  }
  return files
}

function main() {
  const root = process.cwd()
  const after = readHead(root)
  const errors = checkFiles(after)
  const base = process.env.BASE_SHA
  if (base) {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    const inBase = new Set(git('ls-tree', '-r', '-z', '--name-only', base).split('\0'))
    const before = {}
    for (const path of [ENTRY, PROHIBITIONS, GOVERNANCE, '01-constitution/stance.md']) {
      if (inBase.has(path)) before[path] = git('show', `${base}:${path}`)
    }
    const changed = git('diff', '--name-only', '-z', '--no-renames', `${base}...HEAD`).split('\0').filter(Boolean)
    errors.push(...checkChange({ before, after, changed, title: process.env.PR_TITLE ?? '', body: (process.env.PR_BODY ?? '').replaceAll('\r', '') }))
  }
  for (const error of errors) console.error(`- ${error}`)
  if (errors.length > 0) process.exit(1)
  console.log('約束の検査は通った')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
