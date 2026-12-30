import { useEffect, useState } from 'react'

const rp = (n) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n)
const today = () => new Date().toLocaleDateString('en-CA')
const day = (d) => new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, { method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || 'Gagal terhubung ke server'), { status: res.status })
  return data
}

export default function App() {
  const [data, setData] = useState(null)
  const [auth, setAuth] = useState(true)
  const [error, setError] = useState('')

  async function load() {
    const [categories, transactions, summary, budget] = await Promise.all([api('/categories'), api('/transactions'), api('/summary'), api('/budget')])
    setData({ categories, transactions, summary, budget })
    setAuth(true)
  }
  async function run(action) {
    setError('')
    try { await action(); await load(); return true }
    catch (e) {
      if (e.status === 401) { setAuth(false); setData(null) }
      setError(e.message)
      return false
    }
  }
  useEffect(() => { load().catch((e) => e.status === 401 ? setAuth(false) : setError(e.message)) }, [])

  if (!auth) return <Login run={run} error={error} />
  if (!data) return <main><p role="alert">{error || 'Memuat…'}</p></main>
  return <Home {...data} run={run} error={error} logout={() => run(() => api('/logout', 'POST'))} />
}

function Login({ run, error }) {
  const submit = (e) => {
    e.preventDefault()
    run(() => api('/login', 'POST', Object.fromEntries(new FormData(e.target))))
  }
  return (
    <main>
      <h1>Kas Keluarga</h1>
      <form className="box" onSubmit={submit}>
        <label>Username<input name="username" autoComplete="username" autoCapitalize="none" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && error !== 'Silakan login' && <p role="alert">{error}</p>}
        <button>Masuk</button>
      </form>
    </main>
  )
}

const blank = () => ({ amount: '', categoryId: '', note: '', date: today() })
const PAGES = ['Dashboard', 'Transaksi', 'Budget', 'Kategori']
const COLORS = ['#0d5c52', '#d9822b', '#b23a2b', '#3b6fb6', '#8a5aa8', '#8c9a95']
const monthName = (m) => new Date(m + '-01').toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const total = (list, type) => list.reduce((n, t) => n + (t.category.type === type ? t.amount : 0), 0)

function Home({ categories, transactions, summary, budget, run, error, logout }) {
  const [page, setPage] = useState('Dashboard')
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [month, setMonth] = useState(today().slice(0, 7))
  const [filter, setFilter] = useState('')
  const [num, setNum] = useState(1)
  const [start, setStart] = useState(today)

  const months = [...new Set([today().slice(0, 7), ...transactions.map((t) => t.date.slice(0, 7))])].sort().reverse()
  const inMonth = transactions.filter((t) => t.date.startsWith(month))
  const shown = inMonth.filter((t) => !filter || t.categoryId === Number(filter))
  const pages = Math.max(1, Math.ceil(shown.length / 10))
  const current = Math.min(num, pages)

  const sums = {}
  inMonth.filter((t) => t.category.type === 'OUT').forEach((t) => { sums[t.category.name] = (sums[t.category.name] || 0) + t.amount })
  const sorted = Object.entries(sums).sort((a, b) => b[1] - a[1])
  const slices = sorted.length > 6 ? [...sorted.slice(0, 5), ['Lainnya', sorted.slice(5).reduce((n, s) => n + s[1], 0)]] : sorted
  const out = total(inMonth, 'OUT')
  let acc = 0
  const pie = slices.map(([, v], i) => `${COLORS[i]} ${(acc / out) * 100}% ${((acc += v) / out) * 100}%`).join()

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  async function save(e) {
    e.preventDefault()
    setBusy(true)
    const { id, ...f } = form
    const body = { ...f, amount: Number(f.amount), categoryId: Number(f.categoryId) }
    if (await run(() => api('/transactions' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', body))) setForm(null)
    setBusy(false)
  }
  async function removeTx() {
    if (confirm('Hapus transaksi ini?') && await run(() => api('/transactions/' + form.id, 'DELETE'))) setForm(null)
  }
  const edit = (t) => setForm({ id: t.id, amount: t.amount, categoryId: t.categoryId, note: t.note, date: t.date.slice(0, 10) })
  const remove = (c) => confirm(`Hapus ${c.name}?`) && run(() => api('/categories/' + c.id, 'DELETE'))
  function saveCategory(c, type = c?.type) {
    const name = prompt('Nama kategori', c?.name || '')
    if (name?.trim()) run(() => api('/categories' + (c ? '/' + c.id : ''), c ? 'PUT' : 'POST', { name, type }))
  }
  function saveBudget(c) {
    const input = prompt(`Budget ${c.name} per periode (Rp, isi 0 untuk hapus)`, c.budget || '')
    if (input === null) return
    run(() => api('/categories/' + c.id, 'PUT', { name: c.name, type: c.type, budget: Number(input.replace(/[.\s]/g, '')) }))
  }
  function startPeriod() {
    if (confirm(`Mulai periode budget dari ${day(start)}?`)) run(() => api('/period', 'PUT', { date: start }))
  }

  const rows = (list) => (
    <ul>
      {list.map((t) => (
        <li key={t.id}>
          <button className="row" onClick={() => edit(t)}>
            <span><b>{t.category.name}</b><small>{day(t.date)} {t.note}</small></span>
            <b className={t.category.type}>{t.category.type === 'IN' ? '+' : '−'}{rp(t.amount)}</b>
          </button>
        </li>
      ))}
    </ul>
  )
  const budgets = budget.items.map((c) => {
    const left = c.budget - c.spent
    return (
      <div className={'box ' + (left < 0 ? 'over' : c.spent >= c.budget * 0.8 ? 'near' : '')} key={c.id}>
        <b>{c.name}: {left < 0 ? 'lebih ' + rp(-left) : 'sisa ' + rp(left)}</b>
        <progress value={Math.min(c.spent, c.budget)} max={c.budget} aria-label={'Terpakai ' + c.name} />
        <small>Terpakai {rp(c.spent)} dari {rp(c.budget)}</small>
      </div>
    )
  })
  const monthPicker = (
    <select aria-label="Bulan" value={month} onChange={(e) => { setMonth(e.target.value); setNum(1) }}>
      {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
    </select>
  )

  return (
    <div className="shell">
      <nav className="menu">
        <b className="brand">Kas Keluarga</b>
        {PAGES.map((p) => <button key={p} aria-current={p === page ? 'page' : undefined} onClick={() => setPage(p)}>{p}</button>)}
        <button className="brand" onClick={logout}>Keluar</button>
      </nav>
      <main>
        <header><h1>{page}</h1><button className="link out" onClick={logout}>Keluar</button></header>
        {error && !form && <p role="alert">{error}</p>}

        {page === 'Dashboard' && <>
          <section className="balance">
            <p>Sisa saldo</p>
            <strong>{rp(summary.balance)}</strong>
            <div><span>Total masuk {rp(summary.income)}</span><span>Total keluar {rp(summary.expense)}</span></div>
          </section>
          <h2>Pengeluaran per kategori</h2>
          {monthPicker}
          {out ? (
            <div className="box">
              <div className="pie" style={{ background: `conic-gradient(${pie})` }} aria-hidden="true" />
              {slices.map(([name, v], i) => (
                <div className="legend" key={name}><i style={{ background: COLORS[i] }} /><span>{name} ({Math.round((v / out) * 100)}%)</span><b>{rp(v)}</b></div>
              ))}
            </div>
          ) : <p>Belum ada pengeluaran di bulan ini.</p>}
          {!!budgets.length && <><h2>Budget</h2>{budgets}</>}
          <h2>Transaksi terakhir</h2>
          {rows(transactions.slice(0, 5))}
        </>}

        {page === 'Transaksi' && <>
          <div className="filters">
            {monthPicker}
            <select aria-label="Kategori" value={filter} onChange={(e) => { setFilter(e.target.value); setNum(1) }}>
              <option value="">Semua kategori</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="box">
            <b>Rekap {monthName(month)}</b>
            <div className="legend"><span>Masuk</span><b className="IN">{rp(total(inMonth, 'IN'))}</b></div>
            <div className="legend"><span>Keluar</span><b className="OUT">{rp(out)}</b></div>
            <div className="legend"><span>Selisih</span><b>{rp(total(inMonth, 'IN') - out)}</b></div>
          </div>
          {shown.length ? rows(shown.slice((current - 1) * 10, current * 10)) : <p>Belum ada transaksi.</p>}
          <div className="pager">
            <button disabled={current === 1} onClick={() => setNum(current - 1)}>Sebelumnya</button>
            <span>{current} / {pages}</span>
            <button disabled={current === pages} onClick={() => setNum(current + 1)}>Berikutnya</button>
          </div>
        </>}

        {page === 'Budget' && <>
          <p><small>Periode sejak {day(budget.periodStart)}</small></p>
          {budgets.length ? budgets : <p>Belum ada budget. Atur di bawah.</p>}
          <div className="box">
            <label>Tanggal gajian<input type="date" value={start} max={today()} onChange={(e) => setStart(e.target.value)} /></label>
            <button disabled={!start} onClick={startPeriod}>Mulai periode baru</button>
          </div>
          <h2>Atur nominal</h2>
          <ul>
            {categories.filter((c) => c.type === 'OUT').map((c) => (
              <li key={c.id}><button className="row" onClick={() => saveBudget(c)}><span>{c.name}</span><b>{c.budget ? rp(c.budget) : 'Atur'}</b></button></li>
            ))}
          </ul>
        </>}

        {page === 'Kategori' && <>
          <button onClick={() => saveCategory(null, 'OUT')}>Tambah pengeluaran</button>{' '}
          <button onClick={() => saveCategory(null, 'IN')}>Tambah pemasukan</button>
          <ul>
            {categories.map((c) => (
              <li className="item" key={c.id}>
                <span className={c.type}>{c.name}</span>
                <span>
                  <button className="link" onClick={() => saveCategory(c)}>Ubah</button>
                  <button className="link" onClick={() => remove(c)}>Hapus</button>
                </span>
              </li>
            ))}
          </ul>
        </>}
      </main>

      <button className="add" onClick={() => setForm(blank())}>+ Tambah</button>
      {form && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Transaksi">
          <form className="box" onSubmit={save}>
            <b>{form.id ? 'Ubah transaksi' : 'Tambah transaksi'}</b>
            {error && <p role="alert">{error}</p>}
            <label>Nominal (Rp)<input type="number" inputMode="numeric" min="1" max="2000000000" value={form.amount} onChange={set('amount')} required autoFocus /></label>
            <label>Kategori
              <select value={form.categoryId} onChange={set('categoryId')} required>
                <option value="">Pilih kategori</option>
                {['IN', 'OUT'].map((type) => (
                  <optgroup key={type} label={type === 'IN' ? 'Pemasukan' : 'Pengeluaran'}>
                    {categories.filter((c) => c.type === type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <label>Tanggal<input type="date" value={form.date} onChange={set('date')} required /></label>
            <label>Keterangan<input maxLength="200" value={form.note} onChange={set('note')} /></label>
            <button disabled={busy}>Simpan</button>
            {form.id && <button type="button" className="link out" onClick={removeTx}>Hapus transaksi</button>}
            <button type="button" className="link" onClick={() => setForm(null)}>Batal</button>
          </form>
        </div>
      )}
    </div>
  )
}
