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
const ICONS = ['M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z', 'M4 6h16M4 12h16M4 18h16', 'M3 7h18v12H3zM3 11h18', 'M3 3h8l10 10-8 8L3 11zM7 7h.01']
const COLORS = ['#0d5c52', '#d9822b', '#b23a2b', '#3b6fb6', '#8a5aa8', '#8c9a95']
const monthName = (m) => new Date(m + '-01').toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const addMonth = (d) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + 1); return x.toISOString().slice(0, 10) }
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5)
const SMALL = 50000

function insights(transactions, items, start, next) {
  const now = today()
  const elapsed = Math.max(1, daysBetween(start, now) + 1)
  const length = daysBetween(start, next)
  const remaining = Math.max(1, daysBetween(now, next))
  const list = []
  const rations = []
  if (next <= now) list.push(['near', 'Periode', 'Perbarui tanggal', 'Perkiraan gajian sudah lewat. Ubah di menu Budget.'])
  for (const c of items.filter((i) => !i.fixed)) {
    const left = c.budget - c.spent
    if (left <= 0) { list.push([left < 0 ? 'over' : 'near', c.name, left < 0 ? 'Lewat ' + rp(-left) : 'Pas habis', `Terpakai ${rp(c.spent)} dari ${rp(c.budget)}`]); continue }
    const count = transactions.filter((t) => t.categoryId === c.id && t.date.slice(0, 10) >= start && t.date.slice(0, 10) <= now).length
    const runsOut = c.spent ? Math.floor(c.budget / (c.spent / elapsed)) : Infinity
    if (elapsed >= 3 && count >= 3 && runsOut < length) list.push(['near', c.name, `Habis di hari ke-${runsOut}`, `Laju terlalu cepat untuk periode ${length} hari`])
    rations.push([c.name, Math.floor(left / remaining)])
  }
  const fixed = new Set(items.filter((i) => i.fixed).map((i) => i.id))
  const small = transactions.filter((t) => t.category.type === 'OUT' && !t.category.fixed && !fixed.has(t.categoryId)
    && t.amount < SMALL && t.date.slice(0, 10) >= start && t.date.slice(0, 10) <= now)
  if (small.length >= 3) {
    const by = {}
    small.forEach((t) => { by[t.category.name] = (by[t.category.name] || 0) + t.amount })
    const [name, amount] = Object.entries(by).sort((a, b) => b[1] - a[1])[0]
    list.push(['near', 'Bocor halus', rp(small.reduce((n, t) => n + t.amount, 0)), `${small.length} transaksi kecil, terbesar di ${name} (${rp(amount)})`])
  }
  return { list, rations, remaining }
}
const total = (list, type) => list.reduce((n, t) => n + (t.category.type === type ? t.amount : 0), 0)

function Home({ categories, transactions, summary, budget, run, error, logout }) {
  const [page, setPage] = useState('Dashboard')
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [month, setMonth] = useState(today().slice(0, 7))
  const [filter, setFilter] = useState('')
  const [num, setNum] = useState(1)
  const periodStart = budget.periodStart.slice(0, 10)
  const nextPayday = budget.nextPayday?.slice(0, 10) ?? addMonth(periodStart)
  const [start, setStart] = useState(periodStart)
  const [next, setNext] = useState(nextPayday)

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
    if (confirm(`Simpan periode ${day(start)} sampai gajian ${day(next)}?`)) run(() => api('/period', 'PUT', { date: start, next }))
  }

  const rows = (list) => (
    <div className="table">
      <div className="tr th"><span>Tanggal</span><span>Kategori</span><span>Keterangan</span><span>Jumlah</span></div>
      {list.map((t) => (
        <button className="tr" key={t.id} onClick={() => edit(t)}>
          <span className="date">{day(t.date)}</span>
          <span><em className={'chip ' + t.category.type}>{t.category.name}</em></span>
          <span className="note">{t.note || '-'}</span>
          <b className={t.category.type}>{t.category.type === 'IN' ? '+' : '−'}{rp(t.amount)}</b>
        </button>
      ))}
      {!list.length && <p className="muted">Belum ada transaksi.</p>}
    </div>
  )
  const bar = (c) => {
    const spent = budget.items.find((b) => b.id === c.id)?.spent ?? 0
    const left = c.budget - spent
    return (
      <div className={'budget ' + (left < 0 ? 'over' : spent >= c.budget * 0.8 ? 'near' : '')} key={c.id}>
        <div className="between"><b>{c.name}</b><span>{left < 0 ? 'Lebih ' + rp(-left) : 'Sisa ' + rp(left)}</span></div>
        <progress value={Math.min(spent, c.budget)} max={c.budget} aria-label={'Terpakai ' + c.name} />
        <small>{rp(spent)} dari {rp(c.budget)}</small>
      </div>
    )
  }
  const toggleFixed = (c) => run(() => api('/categories/' + c.id, 'PUT', { name: c.name, type: c.type, fixed: !c.fixed }))
  const tips = insights(transactions, budget.items, periodStart, nextPayday)
  const top = budget.items.filter((c) => !c.fixed).sort((a, b) => b.spent / b.budget - a.spent / a.budget).slice(0, 4)
  const stat = (label, value, cls = '') => <div className={'card stat ' + cls}><small>{label}</small><strong>{value}</strong></div>
  const resetPage = (setter) => (e) => { setter(e.target.value); setNum(1) }
  const monthPicker = (
    <select aria-label="Bulan" value={month} onChange={resetPage(setMonth)}>
      {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
    </select>
  )
  const income = total(inMonth, 'IN')

  return (
    <div className="shell">
      <nav className="menu">
        <b className="brand">Kas Keluarga</b>
        {PAGES.map((p, i) => (
          <button key={p} aria-current={p === page ? 'page' : undefined} onClick={() => setPage(p)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[i]} /></svg>{p}
          </button>
        ))}
        <button className="brand" onClick={logout}>Keluar</button>
      </nav>
      <main key={page}>
        <header>
          <h1>{page}</h1>
          <div className="actions">
            {(page === 'Dashboard' || page === 'Transaksi') && monthPicker}
            <button className="add" onClick={() => setForm(blank())}>+ Tambah</button>
            <button className="link out" onClick={logout}>Keluar</button>
          </div>
        </header>
        {error && !form && <p role="alert">{error}</p>}

        {(page === 'Dashboard' || page === 'Transaksi') && (
          <div className="stats">
            {stat('Sisa saldo', rp(summary.balance), 'primary')}
            {stat('Masuk bulan ini', rp(income), 'IN')}
            {stat('Keluar bulan ini', rp(out), 'OUT')}
            {stat('Selisih bulan ini', rp(income - out))}
          </div>
        )}

        {page === 'Dashboard' && <>
          <div className="two">
            <section className="card">
              <h2>Pengeluaran per kategori</h2>
              {out ? (
                <div className="chart">
                  <div className="pie" style={{ background: `conic-gradient(${pie})` }} aria-hidden="true" />
                  <div>
                    {slices.map(([name, v], i) => (
                      <div className="between legend" key={name}><span><i style={{ background: COLORS[i] }} />{name} · {Math.round((v / out) * 100)}%</span><b>{rp(v)}</b></div>
                    ))}
                  </div>
                </div>
              ) : <p className="muted">Belum ada pengeluaran di bulan ini.</p>}
            </section>
            <section className="card">
              <h2>Budget perlu perhatian</h2>
              {top.length ? top.map(bar) : <p className="muted">Belum ada budget.</p>}
              <button className="link" onClick={() => setPage('Budget')}>Lihat semua budget</button>
            </section>
          </div>
          <section className="card">
            <h2>Insight periode ini</h2>
            <div className="rations tips">
              {tips.list.map(([level, label, title, text]) => <div className={level} key={label + title}><small>{label}</small><b>{title}</b><small>{text}</small></div>)}
            </div>
            {!!tips.rations.length && <>
              <p className="muted">Jatah per hari, {tips.remaining} hari lagi</p>
              <div className="rations">
                {tips.rations.map(([name, amount]) => <div key={name}><small>{name}</small><b>{rp(amount)}</b></div>)}
              </div>
            </>}
            {!tips.list.length && !tips.rations.length && <p className="muted">Belum ada temuan.</p>}
          </section>
          <section className="card">
            <div className="between"><h2>Transaksi terakhir</h2><button className="link" onClick={() => setPage('Transaksi')}>Lihat semua</button></div>
            {rows(transactions.slice(0, 5))}
          </section>
        </>}

        {page === 'Transaksi' && (
          <section className="card">
            <div className="between">
              <h2>{shown.length} transaksi</h2>
              <select aria-label="Kategori" value={filter} onChange={resetPage(setFilter)}>
                <option value="">Semua kategori</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {rows(shown.slice((current - 1) * 10, current * 10))}
            <div className="between">
              <button disabled={current === 1} onClick={() => setNum(current - 1)}>Sebelumnya</button>
              <span>{current} / {pages}</span>
              <button disabled={current === pages} onClick={() => setNum(current + 1)}>Berikutnya</button>
            </div>
          </section>
        )}

        {page === 'Budget' && <>
          <section className="card between">
            <div><h2>Periode sejak {day(budget.periodStart)}</h2><small>Isi tanggal gaji masuk dan perkiraan gajian berikutnya.</small></div>
            <div className="actions">
              <label>Gaji masuk<input type="date" value={start} max={today()} onChange={(e) => setStart(e.target.value)} /></label>
              <label>Gajian berikutnya<input type="date" value={next} min={start} onChange={(e) => setNext(e.target.value)} /></label>
              <button disabled={!start || next <= start} onClick={startPeriod}>Simpan periode</button>
            </div>
          </section>
          <div className="grid">
            {categories.filter((c) => c.type === 'OUT').map((c) => (
              <section className="card" key={c.id}>
                {c.budget ? bar(c) : <><b>{c.name}</b><p className="muted">Belum ada budget</p></>}
                <button className="link" onClick={() => saveBudget(c)}>{c.budget ? 'Ubah nominal' : 'Atur budget'}</button>
                <button className="link" onClick={() => toggleFixed(c)}>{c.fixed ? '✓ Pengeluaran tetap' : 'Tandai tetap'}</button>
              </section>
            ))}
          </div>
        </>}

        {page === 'Kategori' && (
          <div className="two">
            {[['OUT', 'Pengeluaran'], ['IN', 'Pemasukan']].map(([type, title]) => (
              <section className="card" key={type}>
                <div className="between"><h2>{title}</h2><button onClick={() => saveCategory(null, type)}>+ Kategori</button></div>
                {categories.filter((c) => c.type === type).map((c) => (
                  <div className="between line" key={c.id}>
                    <em className={'chip ' + type}>{c.name}</em>
                    <span>
                      <button className="link" onClick={() => saveCategory(c)}>Ubah</button>
                      <button className="link" onClick={() => remove(c)}>Hapus</button>
                    </span>
                  </div>
                ))}
              </section>
            ))}
          </div>
        )}
      </main>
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
