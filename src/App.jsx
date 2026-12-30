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

function Home({ categories, transactions, summary, budget, run, error, logout }) {
  const [start, setStart] = useState(today)
  const [form, setForm] = useState(blank)
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const shown = transactions.filter((t) => !filter || t.categoryId === Number(filter))

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    const { id, ...f } = form
    const body = { ...f, amount: Number(f.amount), categoryId: Number(f.categoryId) }
    if (await run(() => api('/transactions' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', body))) setForm(blank())
    setBusy(false)
  }
  const edit = (t) => {
    setForm({ id: t.id, amount: t.amount, categoryId: t.categoryId, note: t.note, date: t.date.slice(0, 10) })
    window.scrollTo({ top: 0 })
  }
  const remove = (path, label) => confirm(`Hapus ${label}?`) && run(() => api(path, 'DELETE'))

  function saveCategory(c, type = c?.type) {
    const name = prompt('Nama kategori', c?.name || '')
    if (name?.trim()) run(() => api('/categories' + (c ? '/' + c.id : ''), c ? 'PUT' : 'POST', { name, type }))
  }

  function startPeriod() {
    if (confirm(`Mulai periode budget dari ${day(start)}?`)) run(() => api('/period', 'PUT', { date: start }))
  }
  function saveBudget(c) {
    const input = prompt(`Budget ${c.name} per periode (Rp, isi 0 untuk hapus)`, c.budget || '')
    if (input === null) return
    const value = Number(input.replace(/[.\s]/g, ''))
    run(() => api('/categories/' + c.id, 'PUT', { name: c.name, type: c.type, budget: value }))
  }

  return (
    <main>
      <header><h1>Kas Keluarga</h1><button className="link" onClick={logout}>Keluar</button></header>
      <section className="balance">
        <p>Sisa saldo</p>
        <strong>{rp(summary.balance)}</strong>
        <div><span>Masuk {rp(summary.income)}</span><span>Keluar {rp(summary.expense)}</span></div>
      </section>
      {error && <p role="alert">{error}</p>}

      <form className="box" onSubmit={save}>
        <label>Nominal (Rp)<input type="number" inputMode="numeric" min="1" max="2000000000" step="1" value={form.amount} onChange={set('amount')} required /></label>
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
        <button disabled={busy}>{form.id ? 'Simpan perubahan' : 'Tambah transaksi'}</button>
        {form.id && <button type="button" className="link" onClick={() => setForm(blank())}>Batal ubah</button>}
      </form>

      <h2>Budget</h2>
      <p><small>Periode sejak {day(budget.periodStart)}</small></p>
      {!budget.items.length && <p>Belum ada budget. Atur lewat Kelola kategori di bawah.</p>}
      {budget.items.map((c) => {
        const left = c.budget - c.spent
        const level = left < 0 ? 'over' : c.spent >= c.budget * 0.8 ? 'near' : ''
        return (
          <div className={'box ' + level} key={c.id}>
            <b>{c.name}: {left < 0 ? 'lebih ' + rp(-left) : 'sisa ' + rp(left)}</b>
            <progress value={Math.min(c.spent, c.budget)} max={c.budget} aria-label={'Terpakai ' + c.name} />
            <small>Terpakai {rp(c.spent)} dari {rp(c.budget)}</small>
          </div>
        )
      })}
      <div className="box">
        <label>Tanggal gajian<input type="date" value={start} max={today()} onChange={(e) => setStart(e.target.value)} /></label>
        <button type="button" disabled={!start} onClick={startPeriod}>Mulai periode baru</button>
      </div>

      <h2>Riwayat</h2>
      <select aria-label="Filter kategori" value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="">Semua kategori</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {!shown.length && <p>Belum ada transaksi. Tambahkan lewat form di atas.</p>}
      <ul>
        {shown.map((t) => (
          <li key={t.id}>
            <div><b>{t.category.name}</b><small>{day(t.date)} {t.note}</small></div>
            <b className={t.category.type}>{t.category.type === 'IN' ? '+' : '−'}{rp(t.amount)}</b>
            <nav>
              <button className="link" onClick={() => edit(t)}>Ubah</button>
              <button className="link" onClick={() => remove('/transactions/' + t.id, 'transaksi ini')}>Hapus</button>
            </nav>
          </li>
        ))}
      </ul>

      <details>
        <summary>Kelola kategori</summary>
        <button onClick={() => saveCategory(null, 'OUT')}>Tambah pengeluaran</button>
        <button onClick={() => saveCategory(null, 'IN')}>Tambah pemasukan</button>
        <ul>
          {categories.map((c) => (
            <li key={c.id}>
              <span className={c.type}>{c.name}</span>
              <nav>
                {c.type === 'OUT' && <button className="link" onClick={() => saveBudget(c)}>Budget</button>}
                <button className="link" onClick={() => saveCategory(c)}>Ubah</button>
                <button className="link" onClick={() => remove('/categories/' + c.id, c.name)}>Hapus</button>
              </nav>
            </li>
          ))}
        </ul>
      </details>
    </main>
  )
}
