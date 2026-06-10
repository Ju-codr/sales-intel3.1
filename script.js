/* ══════════════════════════════════════════
   ENENSYS Sales Intelligence — script.js v4
   ══════════════════════════════════════════ */

const SUPABASE_URL  = 'https://uflolyqkumtmvdhlkksx.supabase.co'
const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVmbG9seXFrdW10bXZkaGxra3N4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA4OTk0MzAsImV4cCI6MjA5NjQ3NTQzMH0.pXBQa3pd5Ek5ciwazGdwYZLDUm_HWNoZpgPh_ad1yjc'
const ANTHROPIC_KEY = '' // Add: 'sk-ant-...'

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON)

let currentUser    = null
let currentProfile = null
let allReports     = []
let currentReport  = null
let allProfiles    = []

// ── HELPERS (top-level — used everywhere) ─────────────────
function initials(name)  { return (name||'').trim().split(' ').filter(Boolean).map(n=>n[0]).join('').toUpperCase().slice(0,2)||'?' }
function timeAgo(date) {
  const d = Math.floor((Date.now() - new Date(date)) / 1000)
  if (d < 60) return 'just now'
  if (d < 3600) return Math.floor(d/60) + 'm ago'
  if (d < 86400) return Math.floor(d/3600) + 'h ago'
  return Math.floor(d/86400) + 'd ago'
}
function scoreBadge(s) {
  const m = { high:['badge-high','High potential'], medium:['badge-medium','Medium'], low:['badge-low','Low'], unanalyzed:['badge-unanalyzed','Pending'] }
  const [c,l] = m[s]||m.unanalyzed
  return `<span class="badge ${c}">${l}</span>`
}
function stagePill(stage) {
  const map = { prospecting:'#94a3b8', qualification:'#f59e0b', demo:'#8b5cf6', proposal:'#3b82f6', negotiation:'#f97316', closed_won:'#22c55e', closed_lost:'#ef4444' }
  const labels = { prospecting:'Prospecting', qualification:'Qualification', demo:'Demo', proposal:'Proposal', negotiation:'Negotiation', closed_won:'Won', closed_lost:'Lost' }
  const color = map[stage]||'#94a3b8'
  return `<span style="font-size:0.68rem;font-weight:600;padding:2px 7px;border-radius:10px;background:${color}20;color:${color}">${labels[stage]||stage}</span>`
}
function copyText(id) { const el=document.getElementById(id); if(!el) return; el.select(); document.execCommand('copy') }
function formatAmount(n) { return n>=1000?(n/1000).toFixed(0)+'k':(n||0).toString() }

// ── LAST VISITED ──────────────────────────
function saveLastVisited(page, reportId=null) {
  localStorage.setItem('si-last-page', page)
  if (reportId) localStorage.setItem('si-last-report', reportId)
}
function restoreLastVisited() {
  const page = localStorage.getItem('si-last-page')
  const reportId = localStorage.getItem('si-last-report')
  if (page === 'report-detail' && reportId) {
    openReport(reportId)
  } else if (page && page !== 'new-report') {
    showPage(page)
  }
}

// ── BREADCRUMB ────────────────────────────
function updateBreadcrumb(parts) {
  const el = document.getElementById('breadcrumb')
  if (!el) return
  // Hide breadcrumb on top-level pages (only 1 part)
  if (parts.length <= 1) {
    el.innerHTML = ''
    el.style.display = 'none'
  } else {
    el.innerHTML = parts.slice(0, -1).map(p =>
      `<span class="bc-link" onclick="${p.action||''}">${p.label}</span><span class="bc-sep">›</span>`
    ).join('')
    el.style.display = 'flex'
  }
  // Always update topbar page title with the last part
  const title = document.getElementById('topbar-page-title')
  if (title) title.textContent = parts[parts.length - 1]?.label || ''
}

// ── FOCUS MODE ────────────────────────────
let focusMode = false
function toggleSettings() {
  const panel = document.getElementById('settings-panel')
  if (panel) panel.style.display = panel.style.display === 'none' ? 'block' : 'none'
}
function toggleFocusMode() {
  focusMode = !focusMode
  document.querySelector('.sidebar').style.display = focusMode ? 'none' : ''
  document.getElementById('btn-focus').textContent = focusMode ? '⊠ Exit Focus' : '⊡ Focus'
  toast(focusMode ? 'Focus mode on — sidebar hidden' : 'Focus mode off', 'info')
}

// ── TOPBAR USER MENU ─────────────────────
function toggleUserMenu() {
  const menu = document.getElementById('topbar-user-menu')
  if (!menu) return
  const isOpen = menu.style.display !== 'none'
  menu.style.display = isOpen ? 'none' : 'block'
  if (!isOpen) {
    // close on outside click
    setTimeout(() => {
      const handler = (e) => {
        if (!document.getElementById('topbar-user')?.contains(e.target) &&
            !menu.contains(e.target)) {
          menu.style.display = 'none'
          document.removeEventListener('click', handler)
        }
      }
      document.addEventListener('click', handler)
    }, 0)
  }
}
function closeUserMenu() {
  const menu = document.getElementById('topbar-user-menu')
  if (menu) menu.style.display = 'none'
}

// ── TOPBAR USER SYNC ─────────────────────
function syncTopbarUser(profile, user) {
  const name = profile?.full_name || user?.email || '?'
  const initials = name.split(' ').map(w => w[0]).slice(0,2).join('').toUpperCase()
  const role = profile?.role || ''
  const el = id => document.getElementById(id)
  if (el('topbar-avatar'))    el('topbar-avatar').textContent = initials
  if (el('topbar-user-name')) el('topbar-user-name').textContent = name.split(' ')[0]
  if (el('topbar-user-role')) el('topbar-user-role').textContent = role
}

// ── DENSITY ───────────────────────────────
const densities = ['compact', 'comfortable', 'spacious']
let currentDensity = localStorage.getItem('si-density') || 'comfortable'
function applyDensity(d) {
  currentDensity = d
  localStorage.setItem('si-density', d)
  document.body.setAttribute('data-density', d)
  document.querySelectorAll('.density-btn').forEach(b => b.classList.toggle('active', b.dataset.d === d))
}

// ── FONT SIZE ─────────────────────────────
let fontSize = parseInt(localStorage.getItem('si-fontsize') || '14')
function applyFontSize(size) {
  fontSize = Math.max(12, Math.min(18, size))
  localStorage.setItem('si-fontsize', fontSize)
  document.documentElement.style.setProperty('--base-font', fontSize + 'px')
  const slider = document.getElementById('font-slider')
  if (slider) slider.value = fontSize
  const label = document.getElementById('font-size-label')
  if (label) label.textContent = fontSize + 'px'
}

// ── COMPANY AUTOCOMPLETE ──────────────────
function setupCompanyAutocomplete() {
  const input = document.getElementById('nr-company')
  if (!input) return
  let dropdown = document.getElementById('company-ac-dropdown')
  if (!dropdown) {
    dropdown = document.createElement('div')
    dropdown.id = 'company-ac-dropdown'
    dropdown.className = 'ac-dropdown'
    input.parentNode.style.position = 'relative'
    input.parentNode.appendChild(dropdown)
  }
  input.addEventListener('input', () => {
    const q = input.value.toLowerCase().trim()
    if (!q || q.length < 2) { dropdown.style.display = 'none'; return }
    const matches = allCompanies?.filter(c => c.name.toLowerCase().includes(q)).slice(0,5) || []
    if (!matches.length) { dropdown.style.display = 'none'; return }
    dropdown.innerHTML = matches.map(c =>
      `<div class="ac-item" onclick="selectCompany('${c.id}','${c.name.replace(/'/g,"\\'")}')">
        <span class="ac-name">${c.name}</span>
        <span class="ac-sub">${c.country||''} ${c.sector?'· '+c.sector:''}</span>
      </div>`
    ).join('')
    dropdown.style.display = 'block'
  })
  document.addEventListener('click', e => {
    if (!input.contains(e.target) && !dropdown.contains(e.target)) dropdown.style.display = 'none'
  })
}

function selectCompany(id, name) {
  document.getElementById('nr-company').value = name
  document.getElementById('company-ac-dropdown').style.display = 'none'
  // Auto-fill country if available
  const co = allCompanies?.find(c => c.id === id)
  if (co?.country && !document.getElementById('nr-country').value) {
    document.getElementById('nr-country').value = co.country
  }
}

let allCompanies = []

// ── SMART PASTE DETECTION ─────────────────
function smartDetectPaste(text) {
  const lower = text.toLowerCase()
  if (lower.includes('linkedin.com/in/') || (text.includes('•') && text.includes('|'))) {
    return 'linkedin'
  }
  if (lower.includes('begin:vcard') || lower.includes('fn:')) return 'vcard'
  if (text.includes('@') && text.split('\n').length < 6) return 'signature'
  return 'text'
}

function parseAndFill(text) {
  if (!text.trim()) return
  const type = smartDetectPaste(text)
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)

  // Show detection badge
  const hint = document.getElementById('paste-hint')
  const typeLabels = { linkedin:'LinkedIn profile', vcard:'VCard contact', signature:'Email signature', text:'Text' }
  hint.textContent = `Detected: ${typeLabels[type]} — auto-filling fields...`
  hint.style.color = 'var(--green-dark)'

  const emailMatch = text.match(/[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/)
  const linkedinMatch = text.match(/linkedin\.com\/in\/[\w-]+/)
  const phoneMatch = text.match(/[\+]?[\d\s\-().]{8,15}/)

  if (emailMatch) document.getElementById('nr-email').value = emailMatch[0]
  if (linkedinMatch) document.getElementById('nr-linkedin').value = 'https://www.' + linkedinMatch[0]

  // VCard parsing
  if (type === 'vcard') {
    const fn = text.match(/FN:(.*)/i)?.[1]?.trim()
    const org = text.match(/ORG:(.*)/i)?.[1]?.trim()
    const title = text.match(/TITLE:(.*)/i)?.[1]?.trim()
    if (fn) {
      const parts = fn.split(' ')
      document.getElementById('nr-firstname').value = parts[0]
      document.getElementById('nr-lastname').value = parts.slice(1).join(' ')
    }
    if (org) document.getElementById('nr-company').value = org
    if (title) document.getElementById('nr-role').value = title
    return
  }

  // Name detection
  for (const line of lines) {
    if (line.includes('@') || line.includes('http') || line.length > 50) continue
    const words = line.split(/\s+/)
    if (words.length >= 2 && words.length <= 4 && /^[A-Za-zÀ-ÿ\s'-]+$/.test(line)) {
      if (!document.getElementById('nr-firstname').value) {
        document.getElementById('nr-firstname').value = words[0]
        document.getElementById('nr-lastname').value = words.slice(1).join(' ')
        break
      }
    }
  }

  // Job title
  const titleKW = ['CTO','CEO','CFO','COO','VP','Director','Head of','Manager','Engineer','Officer','President','Founder']
  for (const line of lines) {
    if (titleKW.some(k => line.includes(k)) && !document.getElementById('nr-role').value) {
      document.getElementById('nr-role').value = line.replace(/[|•·]/g,'').trim()
      break
    }
  }

  // Company — "at Company" or "@ Company" or line after title
  const atMatch = text.match(/(?:at|@|·|•)\s+([A-Za-z0-9][A-Za-z0-9\s&.,'-]{1,40})/i)
  if (atMatch && !document.getElementById('nr-company').value) {
    document.getElementById('nr-company').value = atMatch[1].trim()
  }

  // Country hints
  const countries = ['France','Germany','UK','United Kingdom','USA','Spain','Italy','Netherlands','Belgium','UAE','Singapore','Japan','Australia']
  for (const c of countries) {
    if (text.includes(c) && !document.getElementById('nr-country').value) {
      document.getElementById('nr-country').value = c
      break
    }
  }
}

// ── URL PREFILL ───────────────────────────
function prefillFromURL() {
  const params = new URLSearchParams(window.location.search)
  const fields = { company:'nr-company', country:'nr-country', role:'nr-role', firstname:'nr-firstname', lastname:'nr-lastname', vertical:'nr-vertical' }
  let any = false
  for (const [param, id] of Object.entries(fields)) {
    if (params.has(param)) {
      const el = document.getElementById(id)
      if (el) { el.value = params.get(param); any = true }
    }
  }
  if (any) showPage('new-report')
}

// ── QUICK NOTE GLOBAL (Q shortcut) ────────
let quickNoteTargetId = null
function openQuickNote(reportId) {
  quickNoteTargetId = reportId || currentReport?.id
  if (!quickNoteTargetId) return
  const modal = document.getElementById('modal-quick-note')
  const r = allReports.find(x => x.id === quickNoteTargetId)
  document.getElementById('qn-title').textContent = r ? `Note for ${r.first_name} ${r.last_name}` : 'Quick Note'
  document.getElementById('qn-text').value = ''
  modal.style.display = 'flex'
  setTimeout(() => document.getElementById('qn-text').focus(), 100)
}
async function saveQuickNote() {
  const text = document.getElementById('qn-text').value.trim()
  if (!text || !quickNoteTargetId) return
  const { data: p } = await sb.from('prospects').select('quick_notes').eq('id', quickNoteTargetId).single()
  const existing = p?.quick_notes || ''
  const timestamp = new Date().toLocaleString('en-GB', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' })
  const newNotes = `[${timestamp}] ${text}\n\n${existing}`.trim()
  await sb.from('prospects').update({ quick_notes: newNotes }).eq('id', quickNoteTargetId)
  document.getElementById('modal-quick-note').style.display = 'none'
  toast('Note saved')
  if (currentReport?.id === quickNoteTargetId) {
    const el = document.getElementById('quick-notes-input')
    if (el) el.value = newNotes
  }
}

// ── HOVER PREVIEW ─────────────────────────
let previewTimeout = null
function showPreview(el, report) {
  if (!report?.report) return
  clearTimeout(previewTimeout)
  previewTimeout = setTimeout(() => {
    let preview = document.getElementById('report-preview-popup')
    if (!preview) {
      preview = document.createElement('div')
      preview.id = 'report-preview-popup'
      preview.className = 'preview-popup'
      document.body.appendChild(preview)
    }
    const r = report.report
    preview.innerHTML = `
      <div class="preview-name">${report.first_name} ${report.last_name}</div>
      <div class="preview-company">${report.companies?.name||''} ${report.country?'· '+report.country:''}</div>
      <div class="preview-divider"></div>
      <div class="preview-summary">${(r.company_summary||'').slice(0,140)}${r.company_summary?.length>140?'...':''}</div>
      <div class="preview-divider"></div>
      <div class="preview-pain"><span class="preview-label">Pain</span>${(r.meddpicc?.identify_pain||'').slice(0,100)}...</div>
      <div class="preview-score">${scoreBadge(report.report_score)} ${r.heat_score?`🔥 ${r.heat_score}/10`:''}</div>`
    const rect = el.getBoundingClientRect()
    preview.style.top = (rect.top + window.scrollY - 10) + 'px'
    preview.style.left = (rect.right + 12) + 'px'
    preview.style.display = 'block'
  }, 600)
}
function hidePreview() {
  clearTimeout(previewTimeout)
  const p = document.getElementById('report-preview-popup')
  if (p) p.style.display = 'none'
}

// ── KEYWORD HIGHLIGHT ─────────────────────
function highlightKeywords(text) {
  if (!text) return ''
  const keywords = ['pain','budget','decision','champion','competitor','timeline','urgent','blocked','risk','opportunity','next step']
  let result = text
  keywords.forEach(kw => {
    const re = new RegExp(`\\b(${kw})\\b`, 'gi')
    result = result.replace(re, '<mark class="kw-highlight">$1</mark>')
  })
  return result
}

// ── SWIPE GESTURES (mobile) ───────────────
function setupSwipeGestures() {
  let startX = 0, startY = 0
  document.addEventListener('touchstart', e => {
    startX = e.touches[0].clientX
    startY = e.touches[0].clientY
  }, { passive: true })
  document.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - startX
    const dy = e.changedTouches[0].clientY - startY
    if (Math.abs(dx) < 60 || Math.abs(dy) > 50) return
    const row = e.target.closest('.report-row')
    if (!row) return
    const id = row.querySelector('[onclick*="openReport"]')?.getAttribute('onclick')?.match(/'([^']+)'/)?.[1]
    if (!id) return
    const r = allReports.find(x => x.id === id)
    if (!r) return
    if (dx > 60) { quickPin(id, e); showSwipeFeedback(row, '⭐ Pinned', '#f59e0b') }
    if (dx < -60) { /* archive on left swipe */ archiveFromList(id, row) }
  }, { passive: true })
}

function showSwipeFeedback(row, msg, color) {
  const fb = document.createElement('div')
  fb.className = 'swipe-feedback'
  fb.style.background = color
  fb.textContent = msg
  row.appendChild(fb)
  setTimeout(() => fb.remove(), 1000)
}

async function archiveFromList(id, row) {
  showSwipeFeedback(row, '📦 Archived', '#666')
  await sb.from('prospects').update({ archived: true }).eq('id', id)
  toast('Archived')
  await loadReports()
}

// ── CUSTOM CONFIRM ────────────────────────
let _confirmResolve = null

function showConfirm({ title, desc, icon='⚠️', okLabel='Confirm', okDanger=false }) {
  return new Promise(resolve => {
    _confirmResolve = resolve
    document.getElementById('confirm-icon').textContent  = icon
    document.getElementById('confirm-title').textContent = title
    document.getElementById('confirm-desc').textContent  = desc
    const okBtn = document.getElementById('confirm-ok-btn')
    okBtn.textContent = okLabel
    okBtn.className = okDanger ? 'btn btn-danger-solid' : 'btn btn-primary'
    document.getElementById('modal-confirm').style.display = 'flex'
  })
}

function resolveConfirm(val) {
  document.getElementById('modal-confirm').style.display = 'none'
  if (_confirmResolve) { _confirmResolve(val); _confirmResolve = null }
}

function closeConfirm() { resolveConfirm(false) }

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('modal-confirm').style.display === 'flex') {
    closeConfirm()
  }
})

// ── TOAST ─────────────────────────────────
function toast(msg, type='success', duration=3000) {
  const container = document.getElementById('toast-container')
  const t = document.createElement('div')
  t.className = `toast toast-${type}`
  t.innerHTML = `<span class="toast-icon">${type==='success'?'✓':type==='error'?'✕':'ℹ'}</span><span>${msg}</span>`
  container.appendChild(t)
  setTimeout(() => t.classList.add('show'), 10)
  setTimeout(() => {
    t.classList.remove('show')
    setTimeout(() => t.remove(), 300)
  }, duration)
}

// ── INIT ──────────────────────────────────
sb.auth.onAuthStateChange(async (event, session) => {
  if (session?.user) {
    currentUser = session.user
    try { await loadProfile() } catch(e) { console.error('profile', e) }
    showApp()
    try { await loadReports() } catch(e) { console.error('reports', e) }
    try { loadAlerts() } catch(e) {}
  } else {
    currentUser = null
    document.getElementById('auth-screen').style.display = 'flex'
    document.getElementById('app').style.display = 'none'
  }
})

async function loadProfile() {
  const { data } = await sb.from('profiles').select('*').eq('id', currentUser.id).single()
  currentProfile = data
  const name = data?.full_name || currentUser.email
  document.getElementById('sidebar-username').textContent = name.split(' ')[0]
}
  // Sync topbar user
  syncTopbarUser(data, currentUser)
  const _initials = (data?.full_name||currentUser.email).split(' ').map(w=>w[0]).slice(0,2).join('').toUpperCase()
  const _sav = document.getElementById('sidebar-avatar'); if(_sav) _sav.textContent = _initials

// ── AUTH ──────────────────────────────────
function switchAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach((t,i) => t.classList.toggle('active', (i===0&&tab==='login')||(i===1&&tab==='register')))
  document.getElementById('tab-login').style.display    = tab==='login'    ? 'block' : 'none'
  document.getElementById('tab-register').style.display = tab==='register' ? 'block' : 'none'
  document.getElementById('auth-error').style.display   = 'none'
  document.getElementById('auth-success').style.display = 'none'
}

async function login() {
  const email = document.getElementById('login-email').value.trim()
  const password = document.getElementById('login-password').value
  const errEl = document.getElementById('auth-error')
  const btn = document.getElementById('btn-login')
  errEl.style.display = 'none'
  btn.disabled = true; btn.textContent = 'Signing in...'
  const { error } = await sb.auth.signInWithPassword({ email, password })
  btn.disabled = false; btn.textContent = 'Sign In'
  if (error) { errEl.textContent = 'Invalid email or password'; errEl.style.display = 'block' }
}

async function register() {
  const name = document.getElementById('reg-name').value.trim()
  const email = document.getElementById('reg-email').value.trim()
  const password = document.getElementById('reg-password').value
  const errEl = document.getElementById('auth-error')
  const sucEl = document.getElementById('auth-success')
  const btn = document.getElementById('btn-register')
  errEl.style.display = 'none'; sucEl.style.display = 'none'
  if (!name || !email || password.length < 8) {
    errEl.textContent = 'Please fill all fields (min. 8 character password)'; errEl.style.display = 'block'; return
  }
  btn.disabled = true; btn.textContent = 'Creating...'
  const { error } = await sb.auth.signUp({ email, password, options: { data: { full_name: name } } })
  btn.disabled = false; btn.textContent = 'Create Account'
  if (error) { errEl.textContent = error.message; errEl.style.display = 'block' }
  else { sucEl.textContent = 'Account created! You can now sign in.'; sucEl.style.display = 'block' }
}

async function logout() { await sb.auth.signOut(); location.reload() }
function showApp() {
  document.getElementById('auth-screen').style.display = 'none'
  document.getElementById('app').style.display = 'block'
  try { applyDensity(currentDensity); applyFontSize(fontSize) } catch(e) {}
  setupSwipeGestures()
  prefillFromURL()
  setTimeout(() => {
    setupCompanyAutocomplete()
    restoreLastVisited()
  }, 500)
}
document.getElementById('login-password').addEventListener('keydown', e => { if(e.key==='Enter') login() })

// ── LOAD REPORTS ──────────────────────────
async function loadReports() {
  const { data } = await sb.from('prospects')
    .select('id, first_name, last_name, role, country, vertical, report, report_score, created_at, updated_at, stage, owner_id, pinned, archived, deleted, next_follow_up, notes, companies(name), profiles(full_name)')
    .eq('deleted', false)
    .order('created_at', { ascending: false })
  allReports = (data || []).map(r => ({ ...r, owner_name: r.profiles?.full_name || '' }))
  const countEl = document.getElementById('reports-count')
  if (countEl) countEl.textContent = allReports.length + ' report' + (allReports.length!==1?'s':'')
  filterReports()
  await loadProfiles()
}

// ── NAVIGATION ────────────────────────────
function showPage(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'))
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
  const el = document.getElementById('page-' + page)
  if (el) el.classList.add('active')
  const nav = document.getElementById('nav-' + page)
  if (nav) nav.classList.add('active')
  if (page === 'reports')    { filterReports(); renderFollowUpWidget(); saveLastVisited('reports') }
  if (page === 'trash')      { loadTrash() }
  if (page === 'new-report') { setTimeout(setupCompanyAutocomplete, 100) }
  if (page === 'pipeline')   { renderKanban(); saveLastVisited('pipeline') }
  if (page === 'alerts')     { loadAlerts(); saveLastVisited('alerts') }
  // Breadcrumb
  const crumbs = {
    'reports':     [{ label:'My Reports' }],
    'new-report':  [{ label:'My Reports', action:"showPage('reports')" }, { label:'New Report' }],
    'trash':       [{ label:'My Reports', action:"showPage('reports')" }, { label:'Trash' }],
    'pipeline':    [{ label:'Pipeline' }],
    'alerts':      [{ label:'Market Watch' }],
    'profile':     [{ label:'Profile' }],
  }
  if (crumbs[page]) updateBreadcrumb(crumbs[page])
}

// ── REPORTS LIST ──────────────────────────
function renderReportsList() {
  filterReports()
}

// ── NEW REPORT FORM ───────────────────────
function showNewReport() {
  showPage('new-report')
  document.getElementById('form-error').style.display = 'none'
}

function handlePaste(e) {
  const text = (e.clipboardData || window.clipboardData).getData('text')
  parseAndFill(text)
}

// (parseAndFill: smart version defined later)

function handleCSV(e) {
  const file = e.target.files[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = (ev) => {
    const lines = ev.target.result.split('\n')
    if (lines.length < 2) return
    const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g,''))
    const values  = lines[1].split(',').map(v => v.trim().replace(/"/g,''))
    const row = {}
    headers.forEach((h,i) => row[h] = values[i] || '')

    const mapping = {
      'nr-firstname': ['first_name','firstname','first name','prénom','prenom'],
      'nr-lastname':  ['last_name','lastname','last name','nom'],
      'nr-role':      ['role','job title','title','poste','position'],
      'nr-company':   ['company','company name','entreprise','account'],
      'nr-email':     ['email','e-mail','mail'],
      'nr-country':   ['country','pays'],
      'nr-offer':     ['offer','product','solution','offre'],
      'nr-linkedin':  ['linkedin','linkedin url'],
    }
    Object.entries(mapping).forEach(([fieldId, keys]) => {
      const match = keys.find(k => row[k])
      if (match) document.getElementById(fieldId).value = row[match]
    })
    document.getElementById('paste-hint').textContent = '✅ CSV imported — review and adjust'
    document.getElementById('paste-hint').style.color = 'var(--green-dark)'
  }
  reader.readAsText(file)
}

async function generateNewReport() {
  const firstName = document.getElementById('nr-firstname').value.trim()
  const lastName  = document.getElementById('nr-lastname').value.trim()
  const company   = document.getElementById('nr-company').value.trim()
  const errEl     = document.getElementById('form-error')

  if (!firstName || !lastName || !company) {
    errEl.textContent = 'First name, last name and company are required'
    errEl.style.display = 'block'
    return
  }

  // Create prospect in DB
  const btn = document.getElementById('btn-gen-new')
  btn.disabled = true; btn.textContent = '⏳ Generating...'
  errEl.style.display = 'none'

  const { data: prospect, error } = await sb.from('prospects').insert({
    first_name:   firstName,
    last_name:    lastName,
    role:         document.getElementById('nr-role').value,
    email:        document.getElementById('nr-email').value,
    country:      document.getElementById('nr-country').value,
    vertical:     document.getElementById('nr-vertical').value,
    linkedin_url: document.getElementById('nr-linkedin').value || null,
    notes:        document.getElementById('nr-offer').value,
    owner_id:     document.getElementById('nr-owner')?.value || currentUser.id,
    stage:        document.getElementById('nr-stage')?.value || 'prospecting',
    next_follow_up: document.getElementById('nr-followup')?.value || null,
    status:       'new',
  }).select().single()

  if (error) {
    errEl.textContent = 'Error: ' + error.message
    errEl.style.display = 'block'
    btn.disabled = false; btn.textContent = '✦ Generate Report'
    return
  }

  // Go to report page and generate
  await loadReports()
  await openReport(prospect.id, true)
  btn.disabled = false; btn.textContent = '✦ Generate Report'
}

// ── OPEN REPORT ───────────────────────────
async function openReport(id, autoGenerate = false) {
  const { data: p } = await sb.from('prospects').select('*, companies(name,sector,country)').eq('id', id).single()
  currentReport = p
  renderReportDetail(p)
  loadContacts(id)
  showPage('report-detail')
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
  document.getElementById('nav-reports').classList.add('active')
  saveLastVisited('report-detail', id)
  updateBreadcrumb([
    { label:'My Reports', action:"showPage('reports')" },
    { label:`${p.first_name} ${p.last_name}` }
  ])
  if (autoGenerate) setTimeout(() => generateReport(id), 300)
}

function renderReportDetail(p) {
  const r = p.report

  // ── Command bar ──
  document.getElementById('rd-cmd-name').textContent = p.first_name + ' ' + p.last_name
  document.getElementById('rd-cmd-sub').textContent  = [p.role, p.companies?.name, p.country].filter(Boolean).join(' · ')
  document.getElementById('rd-btn-generate').textContent = r ? '↺ Regenerate' : '✦ Generate'
  document.getElementById('rd-btn-export').style.display    = r ? 'inline-flex' : 'none'
  document.getElementById('rd-btn-duplicate').style.display = r ? 'inline-flex' : 'none'
  const pinIcon = document.getElementById('rd-pin-icon')
  const pinBtn  = document.getElementById('rd-btn-pin')
  if (pinIcon) pinIcon.textContent = p.pinned ? '⭐' : '☆'
  if (pinBtn) pinBtn.classList.toggle('active', !!p.pinned)
  const archBtn = document.getElementById('rd-btn-archive')
  if (archBtn) archBtn.title = p.archived ? 'Unarchive' : 'Archive'

  // ── Left sidebar info ──
  document.getElementById('rd-avatar').textContent = initials(p.first_name + ' ' + p.last_name)
  document.getElementById('rd-name').textContent   = p.first_name + ' ' + p.last_name
  document.getElementById('rd-sub').textContent    = [p.role, p.companies?.name || ''].filter(Boolean).join(' · ')
  document.getElementById('rd-meta').innerHTML     =
    (p.vertical ? `<span class="badge badge-vertical">${p.vertical}</span> ` : '') +
    (r ? scoreBadge(p.report_score) : '<span class="badge badge-unanalyzed">No report</span>')

  const stageEl = document.getElementById('rd-stage-select')
  if (stageEl && p.stage) stageEl.value = p.stage

  const fuEl = document.getElementById('followup-input')
  if (fuEl) fuEl.value = p.next_follow_up || ''

  const heatWrap = document.getElementById('rds-heat-wrap')
  const heatEl   = document.getElementById('rds-heat')
  if (r?.heat_score && heatWrap && heatEl) {
    heatWrap.style.display = 'block'
    const c = r.heat_score >= 7 ? '#6fa832' : r.heat_score >= 4 ? '#d97706' : '#dc2626'
    heatEl.innerHTML = `<div class="rds-heat-bar"><div class="rds-heat-fill" style="width:${r.heat_score*10}%;background:${c}"></div></div>
      <span style="font-size:1.3rem;font-weight:800;color:${c}">${r.heat_score}<span style="font-size:0.75rem;color:#aaa">/10</span></span>`
  } else if (heatWrap) {
    heatWrap.style.display = 'none'
  }

  // ── Right cards area ──
  const content = document.getElementById('rd-content')

  if (!r) {
    content.innerHTML = `
      <!-- Contacts always visible -->
      <div id="contacts-section"></div>
      <!-- Notes always visible -->
      <div class="rd-card rd-card-open">
        <div class="rd-card-head">
          <span class="rd-card-icon">📝</span>
          <span class="rd-card-title">Meeting Notes</span>
          <span id="notes-saved" style="display:none;color:var(--green-dark);font-size:0.75rem;font-weight:600;margin-left:8px">✓ Saved</span>
        </div>
        <div class="rd-card-body">
          <textarea id="quick-notes-input" rows="4" placeholder="Add notes after your call or meeting...">${p.quick_notes||''}</textarea>
          <div style="display:flex;justify-content:flex-end;margin-top:8px">
            <button class="btn btn-sm btn-primary" onclick="saveNotes()">Save</button>
          </div>
        </div>
      </div>
      <div class="empty-state" style="padding:40px 20px">
        <div class="empty-icon" style="font-size:2.5rem;opacity:0.15">✦</div>
        <div class="empty-title">Ready to generate</div>
        <div class="empty-desc">Click <strong>✦ Generate</strong> to get a full MEDDPICC + SPIN report${ANTHROPIC_KEY ? ' with live web research' : ' (add Anthropic key for real AI)'}.</div>
      </div>`
    return
  }

  const medd = r.meddpicc || r.meddic || {}

  content.innerHTML = `

    <!-- ── OVERVIEW CARD ── -->
    <div class="rd-card rd-card-open" id="rdc-overview">
      <div class="rd-card-head" onclick="toggleCard('rdc-overview')">
        <span class="rd-card-icon">🏢</span>
        <span class="rd-card-title">Company Overview</span>
        <span class="rd-card-toggle">▲</span>
      </div>
      <div class="rd-card-body">
        <p class="rc-text">${r.company_summary||''}</p>
        <div class="metrics-grid" style="margin-top:14px">
          ${Object.entries(r.key_metrics||{}).filter(([,v])=>v&&v!=='Demo mode').map(([k,v])=>`
            <div class="metric-item">
              <div class="metric-label">${{employees:'Employees',revenue:'Revenue',growth:'Growth',market_position:'Market Position'}[k]||k}</div>
              <div class="metric-value">${v}</div>
            </div>`).join('')}
        </div>
        ${(r.recent_news||[]).length ? `
        <div style="margin-top:16px">
          <div class="rc-title" style="margin-bottom:10px">📰 Recent News</div>
          ${r.recent_news.map(n=>`
            <div class="news-item">
              <div class="news-title">${n.title}</div>
              <div class="news-date">${n.date}</div>
              <div class="news-impact">${n.impact}</div>
            </div>`).join('')}
        </div>` : ''}
      </div>
    </div>

    <!-- ── MEDDPICC CARD ── -->
    <div class="rd-card" id="rdc-meddpicc">
      <div class="rd-card-head" onclick="toggleCard('rdc-meddpicc')">
        <span class="rd-card-icon">🎯</span>
        <span class="rd-card-title">MEDDPICC Framework</span>
        <span class="rd-card-toggle">▼</span>
      </div>
      <div class="rd-card-body" style="display:none">
        ${[
          {key:'metrics',          l:'M', label:'Metrics',            desc:'Quantifiable value',       bg:'#e8f5d0', c:'#4a7a10'},
          {key:'economic_buyer',   l:'E', label:'Economic Buyer',     desc:'Budget owner',             bg:'#1a1a1a', c:'#8dc63f'},
          {key:'decision_criteria',l:'D', label:'Decision Criteria',  desc:'How they pick vendors',    bg:'#eef2ff', c:'#4338ca'},
          {key:'decision_process', l:'D', label:'Decision Process',   desc:'Steps & timeline',         bg:'#f0f9ff', c:'#0369a1'},
          {key:'paper_process',    l:'P', label:'Paper Process',      desc:'Procurement & legal',      bg:'#f5f3ff', c:'#6d28d9'},
          {key:'identify_pain',    l:'I', label:'Identified Pain',    desc:'Core business pains',      bg:'#fff1f2', c:'#be123c'},
          {key:'champion',         l:'C', label:'Champion',           desc:'Internal advocate',        bg:'#fdf4ff', c:'#7e22ce'},
          {key:'competition',      l:'C', label:'Competition',        desc:'Who else is in the deal',  bg:'#fff7ed', c:'#c2410c'},
        ].map(item=>`
          <div class="meddic-item">
            <div class="meddic-letter" style="background:${item.bg};color:${item.c}">${item.l}</div>
            <div style="flex:1">
              <div style="font-size:0.875rem;font-weight:700;color:var(--black)">${item.label} <span style="font-size:0.72rem;color:#888;font-weight:400">— ${item.desc}</span></div>
              <div class="meddic-text">${medd[item.key]||'<span style="color:#bbb;font-style:italic">Not analysed</span>'}</div>
            </div>
          </div>`).join('')}
      </div>
    </div>

    <!-- ── SPIN CARD ── -->
    <div class="rd-card" id="rdc-spin">
      <div class="rd-card-head" onclick="toggleCard('rdc-spin')">
        <span class="rd-card-icon">❓</span>
        <span class="rd-card-title">SPIN Questions</span>
        <span class="rd-card-toggle">▼</span>
      </div>
      <div class="rd-card-body" style="display:none">
        ${[
          {key:'situation',  label:'Situation',  desc:'Current state',          color:'#8dc63f'},
          {key:'problem',    label:'Problem',    desc:'Key pain points',        color:'#f59e0b'},
          {key:'implication',label:'Implication',desc:'Consequences of inaction',color:'#ef4444'},
          {key:'need_payoff',label:'Need-Payoff',desc:'Connect to business value',color:'#1a1a1a'},
        ].map(s=>`
          <div class="spin-block" style="border-left-color:${s.color}">
            <div class="spin-block-header">
              <div class="spin-block-label" style="color:${s.color}">${s.label}</div>
              <div class="spin-block-desc">${s.desc}</div>
            </div>
            ${((r.spin||{})[s.key]||[]).map((q,i)=>`
              <div class="spin-q">
                <span class="q-badge" style="background:${s.color}20;color:${s.color}">Q${i+1}</span>
                <span>${q}</span>
              </div>`).join('')}
          </div>`).join('')}
      </div>
    </div>

    <!-- ── BRIEF & NEXT STEPS CARD ── -->
    <div class="rd-card" id="rdc-brief">
      <div class="rd-card-head" onclick="toggleCard('rdc-brief')">
        <span class="rd-card-icon">⭐</span>
        <span class="rd-card-title">Brief & Next Steps</span>
        <span class="rd-card-toggle">▼</span>
      </div>
      <div class="rd-card-body" style="display:none">
        ${r.talking_points?.length ? `
          <div class="rc-title" style="margin-bottom:10px">Key Talking Points</div>
          ${r.talking_points.map((t,i)=>`<div class="brief-point"><div class="brief-num">${i+1}</div><div class="brief-text">${t}</div></div>`).join('')}` : ''}
        ${r.risks?.length ? `
          <div class="rc-title" style="margin:16px 0 10px">⚠ Watch Out</div>
          ${r.risks.map(x=>`<div class="risk-row"><span class="risk-arrow">→</span>${x}</div>`).join('')}` : ''}
        ${r.qualification_questions?.length ? `
          <div class="rc-title" style="margin:16px 0 10px">🎯 First-Call Questions</div>
          ${r.qualification_questions.map((q,i)=>`<div class="brief-point"><div class="brief-num" style="background:#3b82f6;color:white">${i+1}</div><div class="brief-text">${q}</div></div>`).join('')}` : ''}
        ${r.recommended_products?.length ? `
          <div class="rc-title" style="margin:16px 0 10px">📦 Recommended ENENSYS Products</div>
          ${r.recommended_products.map((pr,i)=>`<div class="brief-point"><div class="brief-num" style="background:#1a1a1a;color:#8dc63f">${i+1}</div><div class="brief-text">${pr}</div></div>`).join('')}` : ''}
        ${r.next_steps ? `<div class="rc-title" style="margin:16px 0 10px">🚀 Next Steps</div><p class="rc-text">${r.next_steps}</p>` : ''}
      </div>
    </div>

    <!-- ── TALK TRACK CARD ── -->
    <div class="rd-card" id="rdc-talktrack">
      <div class="rd-card-head" onclick="toggleCard('rdc-talktrack')">
        <span class="rd-card-icon">📞</span>
        <span class="rd-card-title">Talk Track</span>
        <span class="rd-card-toggle">▼</span>
      </div>
      <div class="rd-card-body" style="display:none" id="rtab-talktrack">
        <p style="font-size:0.82rem;color:#888;margin-bottom:12px">5-minute call script tailored to this prospect.</p>
        <button class="btn btn-sm btn-primary" id="btn-gen-talktrack" onclick="generateTalkTrack()">📞 Generate Talk Track</button>
        <div id="talktrack-content" style="margin-top:12px"></div>
      </div>
    </div>

    <!-- ── BATTLECARD CARD ── -->
    <div class="rd-card" id="rdc-battlecard">
      <div class="rd-card-head" onclick="toggleCard('rdc-battlecard')">
        <span class="rd-card-icon">⚔</span>
        <span class="rd-card-title">Competitive Battlecard</span>
        <span class="rd-card-toggle">▼</span>
      </div>
      <div class="rd-card-body" style="display:none" id="rtab-battlecard">
        <p style="font-size:0.82rem;color:#888;margin-bottom:12px">ENENSYS vs Qualcomm, Ericsson, Ateme and others for this deal.</p>
        <button class="btn btn-sm btn-primary" id="btn-gen-battlecard" onclick="generateBattlecard()">⚔ Generate Battlecard</button>
        <div id="battlecard-content" style="margin-top:12px"></div>
      </div>
    </div>

    <!-- ── OBJECTIONS CARD ── -->
    <div class="rd-card" id="rdc-objections">
      <div class="rd-card-head" onclick="toggleCard('rdc-objections')">
        <span class="rd-card-icon">🛡</span>
        <span class="rd-card-title">Objection Handler</span>
        <span class="rd-card-toggle">▼</span>
      </div>
      <div class="rd-card-body" style="display:none" id="rtab-objections">
        <p style="font-size:0.82rem;color:#888;margin-bottom:12px">Likely objections and prepared responses.</p>
        <button class="btn btn-sm btn-primary" id="btn-gen-objections" onclick="generateObjections()">🛡 Generate Objection Handler</button>
        <div id="objections-content" style="margin-top:12px"></div>
      </div>
    </div>

    <!-- ── EMAIL CARD ── -->
    <div class="rd-card" id="rdc-email">
      <div class="rd-card-head" onclick="toggleCard('rdc-email')">
        <span class="rd-card-icon">📧</span>
        <span class="rd-card-title">First Contact Email</span>
        <span class="rd-card-toggle">▼</span>
      </div>
      <div class="rd-card-body" style="display:none">
        <p style="font-size:0.82rem;color:#888;margin-bottom:12px">Personalised outreach email based on this report.</p>
        <button class="btn btn-sm btn-primary" id="btn-gen-email" onclick="generateEmail()">📧 Generate Email</button>
        <div id="email-section" style="display:none;margin-top:14px">
          <textarea id="email-output" rows="8" style="font-family:monospace;font-size:0.82rem"></textarea>
          <div style="display:flex;justify-content:flex-end;margin-top:8px">
            <button class="btn btn-sm" id="btn-copy-email" onclick="copyEmail()">Copy</button>
          </div>
        </div>
      </div>
    </div>

    <!-- ── CONTACTS ── -->
    <div id="contacts-section"></div>

    <!-- ── NOTES CARD ── -->
    <div class="rd-card" id="rdc-notes">
      <div class="rd-card-head" onclick="toggleCard('rdc-notes')">
        <span class="rd-card-icon">📝</span>
        <span class="rd-card-title">Meeting Notes</span>
        <span id="notes-saved" style="display:none;color:var(--green-dark);font-size:0.75rem;font-weight:600;margin-left:8px">✓ Saved</span>
        <span class="rd-card-toggle" style="margin-left:auto">▼</span>
      </div>
      <div class="rd-card-body" style="display:none">
        <textarea id="quick-notes-input" rows="4" placeholder="Add notes after your call or meeting...">${p.quick_notes||''}</textarea>
        <div style="display:flex;justify-content:flex-end;margin-top:8px">
          <button class="btn btn-sm btn-primary" onclick="saveNotes()">Save</button>
        </div>
      </div>
    </div>
  `
}

function toggleCard(id) {
  const card = document.getElementById(id)
  if (!card) return
  const body = card.querySelector('.rd-card-body')
  const toggle = card.querySelector('.rd-card-toggle')
  const open = card.classList.toggle('rd-card-open')
  if (body) body.style.display = open ? 'block' : 'none'
  if (toggle) toggle.textContent = open ? '▲' : '▼'
}

async function updateStageInline(stage) {
  if (!currentReport) return
  await sb.from('prospects').update({ stage }).eq('id', currentReport.id)
  currentReport.stage = stage
  const r = allReports.find(x => x.id === currentReport.id)
  if (r) r.stage = stage
  toast('Stage updated to ' + stage.replace('_', ' '))
}

function switchRTab(id, btn) {
  // Legacy tab switching - now handled by card toggles
  document.querySelectorAll('.rtab').forEach(b => b.classList.remove('active'))
  document.querySelectorAll('.rtab-content').forEach(c => c.classList.remove('active'))
  btn.classList.add('active')
  const el = document.getElementById('rtab-' + id)
  if (el) el.classList.add('active')
}

// ── GENERATE ──────────────────────────────
async function generateReport(id) {
  id = id || currentReport?.id
  if (!id) return
  const btn = document.getElementById('rd-btn-generate')
  btn.disabled = true; btn.textContent = '⏳ Researching...'

  const progress = document.getElementById('rd-progress')
  const step     = document.getElementById('rd-step')
  progress.style.display = 'block'
  document.getElementById('rd-error').style.display = 'none'

  const steps = [
    `Researching ${currentReport?.companies?.name || currentReport?.first_name}...`,
    'Scanning recent news & signals...',
    'Mapping decision process...',
    'Building MEDDPICC framework...',
    'Crafting SPIN questions...',
    'Writing brief & recommendations...',
  ]
  let si = 0
  const tick = () => {
    step.textContent = '● ' + steps[Math.min(si, steps.length-1)]
    document.getElementById('rd-fill').style.width = Math.round((si+1)/steps.length*90)+'%'
    si++
  }
  tick()
  const iv = setInterval(tick, 1800)

  try {
    const { data: p } = await sb.from('prospects').select('*, companies(name,sector,country)').eq('id', id).single()
    const report = ANTHROPIC_KEY ? await callAnthropic(p) : await buildDemoReport(p)
    const { error } = await sb.from('prospects').update({ report, report_score: report.score||'medium' }).eq('id', id)
    if (error) throw new Error(error.message)
    clearInterval(iv)
    progress.style.display = 'none'
    document.getElementById('rd-fill').style.width = '100%'
    currentReport = { ...p, report, report_score: report.score||'medium' }
    await loadReports()
    renderReportDetail(currentReport)
    btn.disabled = false; btn.textContent = '↺ Regenerate'
  } catch(e) {
    clearInterval(iv)
    progress.style.display = 'none'
    document.getElementById('rd-error').textContent = 'Error: ' + e.message
    document.getElementById('rd-error').style.display = 'block'
    btn.disabled = false; btn.textContent = '✦ Retry'
  }
}

// ── ANTHROPIC ─────────────────────────────
async function callAnthropic(p) {
  const prompt = `You are a senior B2B sales analyst at ENENSYS Technologies (broadcast & telecom solutions: eMBMS, 5G Broadcast, DVB, ATSC3, network monitoring).

DEEP RESEARCH MISSION on this prospect:
Contact: ${p.first_name} ${p.last_name}, ${p.role} at ${p.companies?.name||p.notes} (${p.companies?.sector||''}, ${p.companies?.country||p.country})
ENENSYS Vertical: ${p.vertical}
LinkedIn: ${p.linkedin_url||'N/A'}
Context: ${p.notes||''}

Perform these web searches IN ORDER (be thorough — this is a deep research, not a quick scan):
1. Official company website — understand their business, scale, infrastructure
2. Recent news (last 6 months) — strategic moves, announcements, challenges
3. Leadership team & decision-makers — who runs technology and procurement
4. Public tenders, RFPs or technology projects they have announced
5. Their current technology stack and vendors (look for competitor mentions: Qualcomm, Ericsson, Ateme, Harmonic)
6. Financial health — revenue, funding, budget signals
7. Industry context — what regulatory/market pressure are they under
8. ENENSYS relevant products for their use case

Then generate a COMPLETE, DETAILED and SPECIFIC sales intelligence report.
Every MEDDPICC field must be specific to THIS company (names, numbers, dates when found) — never generic.

Reply ONLY with valid JSON (no markdown, no backticks):
{
  "generated_at": "${new Date().toISOString()}",
  "company_summary": "3-4 sentences: business, scale, strategic direction, why now is a good/bad time to engage",
  "key_metrics": {"employees":"","revenue":"","growth":"","market_position":""},
  "recent_news": [{"title":"specific headline","date":"","impact":"sales implication for ENENSYS"}],
  "meddpicc": {
    "metrics": "Quantifiable business outcomes THEY care about, with numbers found in research",
    "economic_buyer": "WHO controls budget (name if found), their priorities, how to reach them",
    "decision_criteria": "How THIS company evaluates vendors based on their history and sector",
    "decision_process": "Their specific buying process, timeline, key stakeholders",
    "paper_process": "Their procurement/legal/contract process — public tender? framework agreements? typical contract length",
    "identify_pain": "SPECIFIC pains found in research: aging infra, compliance deadlines, capacity issues, competitor pressure",
    "champion": "Best champion profile at this company (name if found), why they would advocate",
    "competition": "Which competitors are LIKELY ALREADY IN (from research), their weaknesses, ENENSYS differentiation"
  },
  "spin": {
    "situation": ["3 questions referencing their ACTUAL current setup"],
    "problem": ["3 questions about THEIR specific pains found in research"],
    "implication": ["3 questions amplifying THEIR specific risks"],
    "need_payoff": ["3 questions connecting ENENSYS value to THEIR goals"]
  },
  "qualification_questions": ["3 sharp questions for the FIRST call to qualify this opportunity fast"],
  "recommended_products": ["ENENSYS products to position in priority order with one-line why"],
  "talking_points": ["3 specific points referencing research findings"],
  "risks": ["2 deal risks specific to this company"],
  "next_steps": "Concrete recommended actions for the next 2 weeks",
  "heat_score": 7,
  "heat_score_reason": "One sentence justifying the score based on research findings",
  "score": "high"
}

IMPORTANT: meddpicc must have ALL 8 keys including paper_process. Be SPECIFIC — generic answers are useless to salespeople.`

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type':'application/json', 'x-api-key':ANTHROPIC_KEY, 'anthropic-version':'2023-06-01', 'anthropic-beta':'web-search-2025-03-05' },
    body: JSON.stringify({ model:'claude-sonnet-4-20250514', max_tokens:2500, tools:[{type:'web_search_20250305',name:'web_search'}], messages:[{role:'user',content:prompt}] })
  })
  const d = await res.json()
  let t = ''; for (const b of d.content||[]) if (b.type==='text') t+=b.text
  const c = t.replace(/```json|```/g,'').trim()
  try { return JSON.parse(c) } catch { return JSON.parse(c.match(/\{[\s\S]*\}/)[0]) }
}

async function buildDemoReport(p) {
  await new Promise(r => setTimeout(r, 3000))
  const co = p.companies?.name || p.notes?.split('\n')[0] || 'the company'
  const v  = p.vertical || 'this vertical'
  return {
    generated_at: new Date().toISOString(),
    company_summary: `${co} is a key player in the ${p.companies?.sector||v} sector. This demo report was generated without an Anthropic API key. Add your key in script.js to get real AI-powered analysis with live web research on every prospect.`,
    key_metrics: { employees:'N/A (demo)', revenue:'N/A (demo)', growth:'N/A (demo)', market_position:'N/A (demo)' },
    recent_news: [{ title:'Demo mode active', date:new Date().toLocaleDateString('en-GB'), impact:`Add ANTHROPIC_KEY to get real-time news and signals for ${co}.` }],
    meddpicc: {
      metrics:          `Key KPIs for ${v}: network uptime, bandwidth efficiency, coverage expansion, OpEx reduction. Define specific ROI metrics before the meeting.`,
      economic_buyer:   `Typically ${p.role||'C-level executive'} or VP Engineering/Operations. Confirm budget ownership early and map financial approval chain.`,
      decision_criteria:`Technical performance, standards compliance (eMBMS/DVB/ATSC3), vendor support quality, total cost of ownership, integration complexity.`,
      decision_process: `RFI → technical evaluation → POC/lab trial → RFP → commercial negotiation → approval. Typical cycle: 6-18 months for infrastructure projects.`,
      paper_process:    `Procurement typically involves legal review, IT security sign-off, and finance approval. Public sector may require tender process. Identify procurement contact early — often separate from technical decision-maker.`,
      identify_pain:    `Legacy network migration pressure, capacity constraints, regulatory compliance deadlines, competitive pressure to modernise broadcast/telecom infrastructure.`,
      champion:         `Target the Head of Networks or Senior Engineer who experiences the pain daily. They influence the technical decision and can sponsor internally.`,
      competition:      `Likely competitors: Qualcomm (5G Broadcast), Ericsson (broadcast IP), Ateme (encoding). Differentiate on ENENSYS broadcast expertise, certification, and dedicated support.`,
    },
    spin: {
      situation:   [`How is your current ${v} infrastructure architected today?`, `What solutions are you currently using for this use case?`, `What are your main network rollout or upgrade priorities for the next 12-18 months?`],
      problem:     [`What are the biggest technical limitations of your current setup?`, `Where do you experience the most pain in terms of capacity or reliability?`, `Are there compliance or regulatory requirements you're struggling to meet?`],
      implication: [`What is the business impact if these network issues remain unresolved?`, `How does this affect your SLAs and end-user experience?`, `What happens to your competitive position if you delay this infrastructure upgrade?`],
      need_payoff: [`If you could eliminate this bottleneck, how would that change your operations?`, `What would a 30% improvement in network efficiency mean for your business?`, `How important is it to have a proven, certified solution you can deploy with confidence?`],
    },
    talking_points: [
      `ENENSYS has deployed ${v} solutions in 50+ countries — reference similar accounts in ${p.companies?.country||'the region'}`,
      `Our solution is the only one certified for both eMBMS and 5G Broadcast simultaneously — key differentiator`,
      `Offer a no-risk lab trial to validate performance before any commitment`,
    ],
    risks: [
      `Long procurement cycles — keep momentum with regular technical workshops and champion enablement`,
      `Budget constraints — prepare a phased deployment option to reduce initial capex`,
    ],
    next_steps: `1) Schedule a 30-min discovery call to confirm pain points. 2) Send relevant customer case study. 3) Propose a technical workshop with their engineering team.`,
    heat_score: 5,
    heat_score_reason: 'Demo mode — add Anthropic key for a real AI-powered score based on company signals and fit.',
    score: 'medium',
  }
}

// ── EXPORT PDF ────────────────────────────
async function exportReport() {
  const p = currentReport
  if (!p?.report) return
  const r = p.report
  const company = p.companies?.name || p.notes?.split('\n')[0] || '—'

  const win = window.open('', '_blank')
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8">
  <title>ENENSYS — ${p.first_name} ${p.last_name}</title>
  <style>
    * { box-sizing:border-box; margin:0; padding:0; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; color:#1a1a1a; padding:40px; max-width:820px; margin:0 auto; font-size:13px; }
    .header { display:flex; align-items:center; justify-content:space-between; padding-bottom:20px; border-bottom:3px solid #8dc63f; margin-bottom:24px; }
    .header-left h1 { font-size:1.4rem; font-weight:700; }
    .header-left p { font-size:0.85rem; color:#666; margin-top:4px; }
    .header-badge { background:#8dc63f; color:#1a1a1a; padding:4px 12px; border-radius:20px; font-size:0.75rem; font-weight:700; }
    .score-bar { display:flex; align-items:center; gap:10px; background:#f8f8f8; border-radius:8px; padding:12px 16px; margin-bottom:20px; }
    .score-num { font-size:2rem; font-weight:800; color:#8dc63f; }
    .score-label { font-size:0.85rem; color:#666; }
    .score-explain { font-size:0.82rem; color:#444; margin-top:2px; }
    h2 { font-size:0.65rem; font-weight:700; color:#888; text-transform:uppercase; letter-spacing:0.1em; margin:20px 0 10px; padding-bottom:6px; border-bottom:1px solid #eee; }
    .summary { font-size:0.875rem; color:#444; line-height:1.75; margin-bottom:16px; }
    .meddic-row { display:flex; gap:10px; margin-bottom:12px; padding-bottom:12px; border-bottom:1px solid #f5f5f5; }
    .meddic-row:last-child { border-bottom:none; }
    .ml { width:28px; height:28px; border-radius:6px; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:0.8rem; flex-shrink:0; }
    .mk { font-size:0.82rem; font-weight:700; margin-bottom:2px; }
    .mv { font-size:0.82rem; color:#444; line-height:1.55; }
    .spin-block { border-left:3px solid #8dc63f; padding:10px 14px; margin-bottom:10px; background:#fafafa; border-radius:0 6px 6px 0; }
    .spin-title { font-weight:700; font-size:0.82rem; margin-bottom:6px; }
    .spin-q { font-size:0.82rem; color:#444; margin-bottom:4px; padding-left:8px; }
    .brief-item { display:flex; gap:8px; margin-bottom:8px; font-size:0.82rem; color:#444; }
    .brief-num { width:20px; height:20px; background:#8dc63f; color:#1a1a1a; border-radius:4px; display:flex; align-items:center; justify-content:center; font-size:0.68rem; font-weight:800; flex-shrink:0; }
    .risk { padding:8px 10px; background:#fff8f8; border-left:3px solid #fca5a5; border-radius:0 6px 6px 0; margin-bottom:6px; font-size:0.82rem; color:#444; }
    .footer { margin-top:32px; padding-top:16px; border-top:1px solid #eee; font-size:0.72rem; color:#aaa; display:flex; justify-content:space-between; }
    .notes-box { background:#fffbea; border:1px solid #fde68a; border-radius:8px; padding:12px 14px; font-size:0.82rem; color:#444; line-height:1.65; white-space:pre-wrap; }
    @media print { body { padding:20px; } }
  </style></head><body>
  <div class="header">
    <div class="header-left">
      <h1>${p.first_name} ${p.last_name}</h1>
      <p>${[p.role, company, p.country].filter(Boolean).join(' · ')}</p>
    </div>
    <div>
      ${p.vertical ? `<div class="header-badge">${p.vertical}</div>` : ''}
      <div style="font-size:0.72rem;color:#aaa;text-align:right;margin-top:4px">${new Date(r.generated_at).toLocaleDateString('en-GB')}</div>
    </div>
  </div>

  ${r.heat_score ? `
  <div class="score-bar">
    <div class="score-num">${r.heat_score}/10</div>
    <div>
      <div class="score-label">Heat Score</div>
      <div class="score-explain">${r.heat_score_reason||''}</div>
    </div>
  </div>` : ''}

  <h2>Company Overview</h2>
  <p class="summary">${r.company_summary||''}</p>

  <h2>MEDDPICC</h2>
  ${[
    {key:'metrics',l:'M',label:'Metrics',bg:'#e8f5d0',c:'#4a7a10'},
    {key:'economic_buyer',l:'E',label:'Economic Buyer',bg:'#1a1a1a',c:'#8dc63f'},
    {key:'decision_criteria',l:'D',label:'Decision Criteria',bg:'#eef2ff',c:'#4338ca'},
    {key:'decision_process',l:'D',label:'Decision Process',bg:'#f0f9ff',c:'#0369a1'},
    {key:'identify_pain',l:'I',label:'Identified Pain',bg:'#fff1f2',c:'#be123c'},
    {key:'champion',l:'C',label:'Champion',bg:'#fdf4ff',c:'#7e22ce'},
    {key:'competition',l:'C',label:'Competition',bg:'#fff7ed',c:'#c2410c'},
  ].map(item=>`
    <div class="meddic-row">
      <div class="ml" style="background:${item.bg};color:${item.c}">${item.l}</div>
      <div><div class="mk">${item.label}</div><div class="mv">${(r.meddpicc||{})[item.key]||''}</div></div>
    </div>`).join('')}

  <h2>SPIN Questions</h2>
  ${[
    {key:'situation',label:'Situation',color:'#8dc63f'},
    {key:'problem',label:'Problem',color:'#f59e0b'},
    {key:'implication',label:'Implication',color:'#ef4444'},
    {key:'need_payoff',label:'Need-Payoff',color:'#1a1a1a'},
  ].map(s=>`
    <div class="spin-block" style="border-left-color:${s.color}">
      <div class="spin-title" style="color:${s.color}">${s.label}</div>
      ${((r.spin||{})[s.key]||[]).map((q,i)=>`<div class="spin-q">${i+1}. ${q}</div>`).join('')}
    </div>`).join('')}

  <h2>Key Talking Points</h2>
  ${(r.talking_points||[]).map((t,i)=>`<div class="brief-item"><div class="brief-num">${i+1}</div><span>${t}</span></div>`).join('')}

  <h2>Watch Out</h2>
  ${(r.risks||[]).map(x=>`<div class="risk">→ ${x}</div>`).join('')}

  ${r.next_steps ? `<h2>Recommended Next Steps</h2><p class="summary">${r.next_steps}</p>` : ''}

  ${p.quick_notes ? `<h2>Meeting Notes</h2><div class="notes-box">${p.quick_notes}</div>` : ''}

  <div class="footer">
    <span>ENENSYS Sales Intelligence — Confidential</span>
    <span>Generated ${new Date(r.generated_at).toLocaleDateString('en-GB')}</span>
  </div>
  <script>window.onload=()=>{window.print()}<\/script>
  </body></html>`)
  win.document.close()
}

// ── QUICK NOTES ───────────────────────────
async function saveNotes() {
  const notes = document.getElementById('quick-notes-input').value
  const { error } = await sb.from('prospects').update({ quick_notes: notes }).eq('id', currentReport.id)
  if (!error) {
    currentReport.quick_notes = notes
    document.getElementById('notes-saved').style.display = 'inline'
    setTimeout(() => document.getElementById('notes-saved').style.display = 'none', 2000)
  }
}

// ── EMAIL GENERATOR ───────────────────────
async function generateEmail() {
  const p = currentReport
  if (!p?.report) return
  const r = p.report
  const btn = document.getElementById('btn-gen-email')
  btn.disabled = true; btn.textContent = '⏳ Writing...'

  let email = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:600,messages:[{role:'user',content:`Write a short, personalised first-contact email from an ENENSYS salesperson to ${p.first_name} ${p.last_name}, ${p.role} at ${p.companies?.name||'their company'}.
Based on this intelligence:
- Main pain: ${r.meddpicc?.identify_pain||''}
- Key metrics they care about: ${r.meddpicc?.metrics||''}
- ENENSYS vertical: ${p.vertical}
Rules: max 5 sentences, no buzzwords, reference one specific insight, end with a soft CTA (15-min call). Subject line included. Plain text only.`}]})
    })
    const d = await res.json()
    email = d.content?.[0]?.text || ''
  } else {
    email = `Subject: Quick question about your ${p.vertical||'network'} infrastructure\n\nHi ${p.first_name},\n\nI came across ${p.companies?.name||'your company'} and noticed you're likely dealing with ${r.meddpicc?.identify_pain?.split('.')[0]||'network capacity challenges'}.\n\nAt ENENSYS, we've helped similar organisations in the ${p.vertical||'broadcast & telecom'} space achieve measurable improvements in ${r.meddpicc?.metrics?.split(',')[0]||'network efficiency'}.\n\nWould you be open to a 15-minute call to see if there's a fit?\n\nBest regards`
  }

  document.getElementById('email-output').value = email
  document.getElementById('email-section').style.display = 'block'
  btn.disabled = false; btn.textContent = '📧 Generate Email'
}

function copyEmail() {
  const el = document.getElementById('email-output')
  el.select()
  document.execCommand('copy')
  const btn = document.getElementById('btn-copy-email')
  btn.textContent = '✅ Copied!'
  setTimeout(() => btn.textContent = 'Copy', 1500)
}

// ── DUPLICATE REPORT ──────────────────────
async function duplicateReport() {
  if (!currentReport) return
  const p = currentReport
  const { data, error } = await sb.from('prospects').insert({
    first_name:   p.first_name,
    last_name:    p.last_name + ' (copy)',
    role:         p.role,
    email:        p.email,
    country:      p.country,
    vertical:     p.vertical,
    linkedin_url: p.linkedin_url,
    notes:        p.notes,
    owner_id:     currentUser.id,
    status:       'new',
    report:       p.report,
    report_score: p.report_score,
  }).select().single()
  if (error) { alert('Error: ' + error.message); return }
  await loadReports()
  openReport(data.id)
}

// ── DELETE ────────────────────────────────
async function deleteReport() {
  await softDelete()
}

// ── TALK TRACK ────────────────────────────
async function generateTalkTrack() {
  const p = currentReport; if (!p?.report) return
  const r = p.report
  const btn = document.getElementById('btn-gen-talktrack')
  btn.disabled = true; btn.textContent = '⏳ Writing script...'
  let script = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:800,messages:[{role:'user',content:`Write a 5-minute sales call script for an ENENSYS rep calling ${p.first_name} ${p.last_name} (${p.role} at ${p.companies?.name||'their company'}).
Pain: ${r.meddpicc?.identify_pain||''}
Economic buyer info: ${r.meddpicc?.economic_buyer||''}
Key metrics: ${r.meddpicc?.metrics||''}
Format: Opening (30s) → Discovery questions (2min) → Value prop (1.5min) → Next step ask (30s). Use [PAUSE] for natural breaks. Be conversational, not salesy.`}]})
    })
    const d = await res.json(); script = d.content?.[0]?.text||''
  } else {
    script = `📞 TALK TRACK — ${p.first_name} ${p.last_name} at ${p.companies?.name||'their company'}\n\n━━ OPENING (30s) ━━\n"Hi ${p.first_name}, this is [Your Name] from ENENSYS. I'll be brief — I've been looking at ${p.companies?.name||'your company'} and I think there might be a fit with what we do in ${p.vertical||'broadcast & telecom'}. Do you have 5 minutes?\n[PAUSE]\n\n━━ DISCOVERY (2 min) ━━\n"Great. I'm curious — how are you currently handling [pain area]? And is that something that's becoming more of a priority for you given [recent industry trend]?\n[PAUSE — let them talk]\n\n━━ VALUE PROP (1.5 min) ━━\n"That's exactly what we see with a lot of ${p.companies?.sector||'operators'} at the moment. What we do at ENENSYS is [specific solution for their vertical]. We recently helped [similar company] achieve [concrete result]. The key difference vs what you're probably using today is [differentiator].\n[PAUSE]\n\n━━ NEXT STEP (30s) ━━\n"Would it make sense to set up a 20-minute call with our technical team to walk you through how this would work for your specific setup? I could do [day] or [day] — what works for you?"\n\n⚠ Add Anthropic key for a personalised script based on this prospect's real data.`
  }
  document.getElementById('talktrack-content').innerHTML = `
    <div style="background:#f8f8f8;border-radius:8px;padding:16px;font-size:0.85rem;line-height:1.8;white-space:pre-wrap;color:#333;font-family:inherit">${script}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button class="btn btn-sm" onclick="copyText('talktrack-text-copy')">Copy Script</button>
    </div>
    <textarea id="talktrack-text-copy" style="position:absolute;left:-9999px">${script}</textarea>`
  btn.disabled = false; btn.textContent = '↺ Regenerate'
}

// ── BATTLECARD ────────────────────────────
async function generateBattlecard() {
  const p = currentReport; if (!p?.report) return
  const btn = document.getElementById('btn-gen-battlecard')
  btn.disabled = true; btn.textContent = '⏳ Analysing competition...'
  let card = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:900,messages:[{role:'user',content:`Create a competitive battlecard for ENENSYS vs likely competitors in a ${p.vertical||'broadcast & telecom'} deal with ${p.companies?.name||'this company'}.
Known competition in deal: ${p.report.meddpicc?.competition||'unknown'}
For each competitor: their pitch, their weaknesses, ENENSYS counter-argument, one killer question to ask the prospect.
Competitors to cover: Qualcomm (5G Broadcast), Ericsson, Ateme, and any others relevant to ${p.vertical}.
Format as clear sections. Be direct and tactical.`}]})
    })
    const d = await res.json(); card = d.content?.[0]?.text||''
  } else {
    card = `⚔ COMPETITIVE BATTLECARD — ${p.vertical||'Broadcast & Telecom'}\n\n━━ vs QUALCOMM (5G Broadcast) ━━\nTheir pitch: "We're the standard for 5G Broadcast, backed by the chipset ecosystem"\nWeaknesses: No broadcast expertise, pure technology play, limited deployment support\nENENSYS counter: "Qualcomm provides the chip — ENENSYS provides the complete certified system with 15 years of broadcast know-how and 50+ country deployments"\nKiller question: "Has Qualcomm done a live deployment at scale in your region?"\n\n━━ vs ERICSSON ━━\nTheir pitch: "Full network stack — one vendor for everything"\nWeaknesses: Broadcast is not their core, expensive, slow support cycles\nENENSYS counter: "Ericsson is a telecom vendor adapting to broadcast. ENENSYS is purpose-built for this — faster deployment, better TCO, dedicated support"\nKiller question: "What's their SLA for a broadcast-specific issue at 2am?"\n\n━━ vs ATEME ━━\nTheir pitch: "Best-in-class encoding and compression"\nWeaknesses: Encoding only — no end-to-end, no network integration\nENENSYS counter: "Ateme solves encoding. ENENSYS solves the entire signal chain from source to receiver"\nKiller question: "What happens when there's an issue at the network layer — who do you call?"\n\n⚠ Add Anthropic key for a personalised battlecard based on this prospect's specific context.`
  }
  document.getElementById('battlecard-content').innerHTML = `
    <div style="background:#f8f8f8;border-radius:8px;padding:16px;font-size:0.85rem;line-height:1.8;white-space:pre-wrap;color:#333">${card}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button class="btn btn-sm" onclick="copyText('battlecard-copy')">Copy</button>
    </div>
    <textarea id="battlecard-copy" style="position:absolute;left:-9999px">${card}</textarea>`
  btn.disabled = false; btn.textContent = '↺ Regenerate'
}

// ── OBJECTION HANDLER ─────────────────────
async function generateObjections() {
  const p = currentReport; if (!p?.report) return
  const btn = document.getElementById('btn-gen-objections')
  btn.disabled = true; btn.textContent = '⏳ Preparing responses...'
  let obj = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:900,messages:[{role:'user',content:`Generate 6 likely sales objections and sharp responses for selling ENENSYS solutions to ${p.first_name} ${p.last_name} (${p.role} at ${p.companies?.name||'their company'}) for ${p.vertical||'broadcast & telecom'}.
Context: ${p.report.meddpicc?.identify_pain||''}.
For each: the objection as they would say it, then a 2-3 sentence response that acknowledges, reframes, and advances the deal. Be direct and confident, not defensive.`}]})
    })
    const d = await res.json(); obj = d.content?.[0]?.text||''
  } else {
    const objections = [
      {o:`"We're happy with our current solution"`, r:`"That's great to hear. Most of our customers said the same before they saw what they were leaving on the table. What would have to be true for you to consider an upgrade in the next 12 months?"`},
      {o:`"Your price is too high"`, r:`"I understand. Let's talk about TCO rather than sticker price — what's the cost of your current limitations? We've seen customers reduce OpEx by 30% within 18 months. Can I walk you through the numbers?"`},
      {o:`"We don't have budget right now"`, r:`"Timing is always a factor. When does your next budget cycle start? I'd rather set up a conversation with your finance team now than miss the window entirely."`},
      {o:`"We need to evaluate other vendors first"`, r:`"Absolutely, that's the right approach. We welcome comparison — we win most competitive evaluations on technical merit. Can I suggest a POC so you're evaluating on real performance data?"`},
      {o:`"We're not ready to make a decision yet"`, r:`"No pressure. What would need to happen for you to be ready? If I can help remove one of those blockers today, would that move things forward?"`},
      {o:`"I'll need to involve other stakeholders"`, r:`"Of course — this decision deserves the right people in the room. Who else should be part of this conversation? I can prepare a tailored brief for each stakeholder if that helps."}`},
    ]
    obj = objections.map(({o,r}) => `🛡 ${o}\n→ ${r}`).join('\n\n')
    obj += '\n\n⚠ Add Anthropic key for objections tailored to this specific prospect.'
  }
  document.getElementById('objections-content').innerHTML = `
    <div style="display:flex;flex-direction:column;gap:12px">${obj.split('\n\n').filter(Boolean).map(block => {
      const lines = block.split('\n')
      const isObj = lines[0].startsWith('🛡')
      if (!isObj) return `<p style="font-size:0.78rem;color:#aaa">${block}</p>`
      return `<div style="background:white;border:1px solid #e8e8e8;border-radius:8px;padding:14px 16px">
        <div style="font-size:0.875rem;font-weight:600;color:#1a1a1a;margin-bottom:6px">${lines[0]}</div>
        <div style="font-size:0.85rem;color:#555;line-height:1.6">${lines.slice(1).join(' ')}</div>
      </div>`
    }).join('')}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button class="btn btn-sm" onclick="copyText('obj-copy')">Copy All</button>
    </div>
    <textarea id="obj-copy" style="position:absolute;left:-9999px">${obj}</textarea>`
  btn.disabled = false; btn.textContent = '↺ Regenerate'
}


// ── VIEW MODE ─────────────────────────────
let viewMode = localStorage.getItem('si-view') || 'list'

function setView(mode) {
  viewMode = mode
  localStorage.setItem('si-view', mode)
  document.querySelectorAll('.view-toggle-btn').forEach(b => b.classList.remove('active'))
  const btn = document.getElementById('vtb-' + mode)
  if (btn) btn.classList.add('active')
  filterReports()
}

function toggleView() {
  const modes = ['list','cards','grid']
  const next = modes[(modes.indexOf(viewMode) + 1) % modes.length]
  setView(next)
}
let filterState = { stage:'', vertical:'', owner:'', show:'active' }
let sortState   = { by:'date', dir:'desc' }

function setPill(el, group) {
  el.closest('.pills').querySelectorAll('.pill').forEach(p => p.classList.remove('active'))
  el.classList.add('active')
  filterState[group] = el.dataset.val || ''
  filterReports()
}

function setSort(el, by) {
  document.querySelectorAll('.pill-sm').forEach(p => p.classList.remove('active'))
  el.classList.add('active')
  if (sortState.by === by) sortState.dir = sortState.dir === 'desc' ? 'asc' : 'desc'
  else { sortState.by = by; sortState.dir = 'desc' }
  document.getElementById('sort-dir-btn').textContent = sortState.dir === 'desc' ? '↓' : '↑'
  filterReports()
}

function toggleSortDir() {
  sortState.dir = sortState.dir === 'desc' ? 'asc' : 'desc'
  document.getElementById('sort-dir-btn').textContent = sortState.dir === 'desc' ? '↓' : '↑'
  filterReports()
}

function filterReports() {
  const q = (document.getElementById('search-reports')?.value||'').toLowerCase()
  const { stage, vertical, owner, show } = filterState

  let list = allReports.filter(r => {
    const name = (r.first_name+' '+r.last_name+' '+(r.companies?.name||'')+' '+(r.country||'')).toLowerCase()
    const matchQ       = !q        || name.includes(q)
    const matchStage   = !stage    || r.stage === stage
    const matchVert    = !vertical || r.vertical === vertical
    const matchOwner   = !owner    || (owner==='mine' ? r.owner_id===currentUser.id : true)
    const matchShow    = show==='pinned'   ? r.pinned :
                         show==='archived' ? r.archived :
                         !r.archived && !r.deleted
    return matchQ && matchStage && matchVert && matchOwner && matchShow
  })

  // Sort
  const scoreOrder = { high:3, medium:2, low:1, unanalyzed:0 }
  const stageOrder = { prospecting:1, qualification:2, demo:3, proposal:4, negotiation:5, closed_won:6, closed_lost:7 }
  list.sort((a,b) => {
    let diff = 0
    if (sortState.by==='name')  diff = (a.first_name+' '+a.last_name).localeCompare(b.first_name+' '+b.last_name)
    if (sortState.by==='score') diff = (scoreOrder[b.report_score]||0) - (scoreOrder[a.report_score]||0)
    if (sortState.by==='stage') diff = (stageOrder[a.stage]||0) - (stageOrder[b.stage]||0)
    if (sortState.by==='date')  diff = new Date(b.created_at) - new Date(a.created_at)
    return sortState.dir === 'asc' ? -diff : diff
  })

  // Pinned always first
  list.sort((a,b) => (b.pinned?1:0) - (a.pinned?1:0))

  const active = Object.values(filterState).some(v => v && v !== 'active')
  const countEl = document.getElementById('reports-count')
  if (countEl) countEl.textContent = list.length + ' report' + (list.length!==1?'s':'') + (active||q?' · filtered':'')

  renderReportsListFiltered(list)
}

function renderReportsListFiltered(reports) {
  const container = document.getElementById('reports-list')
  if (!reports.length) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-icon">🔍</div>
      <div class="empty-title">No reports found</div>
      <div class="empty-desc">Try adjusting your search or filters</div>
      <button class="btn btn-primary" onclick="showPage('new-report')">✦ New Report</button>
    </div>`
    return
  }
  if (viewMode === 'cards') {
    container.innerHTML = `<div class="reports-cards-view">${reports.map(r => reportCardMedium(r)).join('')}</div>`
  } else if (viewMode === 'grid') {
    container.innerHTML = `<div class="reports-grid-view">${reports.map(r => reportCardLarge(r)).join('')}</div>`
  } else {
    container.innerHTML = reports.map(r => reportListRow(r)).join('')
  }
}

// LIST ROW
function reportListRow(r) {
  const stale = r.report && (Date.now() - new Date(r.updated_at||r.created_at)) > 30*24*60*60*1000
  const sp = { prospecting:14, qualification:28, demo:43, proposal:57, negotiation:72, closed_won:100, closed_lost:100 }
  const sc = { closed_won:'#22c55e', closed_lost:'#ef4444' }
  const prog = sp[r.stage]||0
  const col = sc[r.stage]||'#8dc63f'
  const pd = r.report ? encodePreview(r) : null
  return `<div class="report-row ${r.report?'has-report':''} ${r.pinned?'pinned':''} ${r.archived?'archived':''}"
    onclick="openReport('${r.id}')"
    ${pd?`data-preview="${pd}" onmouseenter="showPreviewFromEl(this)" onmouseleave="hidePreview()"`:''}>
    <div class="report-row-avatar">${initials(r.first_name+' '+r.last_name)}</div>
    <div class="report-row-info">
      <div class="report-row-name">
        ${r.first_name} ${r.last_name}
        ${r.archived?'<span class="status-pill archived-pill">Archived</span>':''}
        ${stale?'<span class="status-pill stale-pill">Stale</span>':''}
      </div>
      <div class="report-row-sub">${r.role||''} ${r.companies?.name?'· '+r.companies.name:''} ${r.country?'· '+r.country:''}</div>
      ${r.stage?`<div class="stage-progress-bar"><div class="stage-progress-fill" style="width:${prog}%;background:${col}"></div></div>`:''}
    </div>
    <div class="report-row-right">
      ${r.stage?stagePill(r.stage):''}
      ${r.vertical?`<span class="badge badge-vertical" style="font-size:0.68rem">${r.vertical}</span>`:''}
      ${r.report?scoreBadge(r.report_score):'<span class="badge badge-unanalyzed">No report</span>'}
      ${r.owner_name?`<span class="owner-pill" title="${r.owner_name}">${initials(r.owner_name)}</span>`:''}
      <button class="pin-quick-btn ${r.pinned?'pinned':''}" onclick="quickPin('${r.id}',event)">${r.pinned?'⭐':'☆'}</button>
      <span class="report-row-date">${timeAgo(r.created_at)}</span>
    </div>
  </div>`
}

// MEDIUM CARD (cards view — 3 per row)
function reportCardMedium(r) {
  const stale = r.report && (Date.now() - new Date(r.updated_at||r.created_at)) > 30*24*60*60*1000
  return `<div class="report-card-medium ${r.pinned?'pinned':''}" onclick="openReport('${r.id}')">
    <div class="rcm-top">
      <div class="report-row-avatar" style="width:40px;height:40px;font-size:0.85rem;flex-shrink:0">${initials(r.first_name+' '+r.last_name)}</div>
      <div style="flex:1;min-width:0">
        <div class="rcm-name">${r.first_name} ${r.last_name}</div>
        <div class="rcm-sub">${r.role||''}</div>
        <div class="rcm-company">${r.companies?.name||''} ${r.country?'· '+r.country:''}</div>
      </div>
      <button class="pin-quick-btn ${r.pinned?'pinned':''}" onclick="quickPin('${r.id}',event)" style="align-self:flex-start">${r.pinned?'⭐':'☆'}</button>
    </div>
    <div class="rcm-footer">
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${r.stage?stagePill(r.stage):''}
        ${r.report?scoreBadge(r.report_score):'<span class="badge badge-unanalyzed">—</span>'}
        ${stale?'<span class="status-pill stale-pill">Stale</span>':''}
      </div>
      <span class="report-row-date">${timeAgo(r.created_at)}</span>
    </div>
  </div>`
}

// LARGE CARD (grid view — 2 per row, tall, shows summary)
function reportCardLarge(r) {
  const stale = r.report && (Date.now() - new Date(r.updated_at||r.created_at)) > 30*24*60*60*1000
  const summary = (r.report?.company_summary||'').slice(0,130)
  return `<div class="report-card-large ${r.pinned?'pinned':''}" onclick="openReport('${r.id}')">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px">
      <div class="rcl-avatar">${initials(r.first_name+' '+r.last_name)}</div>
      <button class="pin-quick-btn ${r.pinned?'pinned':''}" onclick="quickPin('${r.id}',event)">${r.pinned?'⭐':'☆'}</button>
    </div>
    <div class="rcl-name">${r.first_name} ${r.last_name}</div>
    <div class="rcl-role">${r.role||''} ${r.companies?.name?'· '+r.companies.name:''}</div>
    <div class="rcl-country">${r.country||''} ${r.vertical?'· '+r.vertical:''}</div>
    ${summary?`<div class="rcl-summary">${summary}${r.report?.company_summary?.length>130?'...':''}</div>`:'<div class="rcl-no-report">No report generated yet</div>'}
    <div class="rcl-footer">
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px">
        ${r.stage?stagePill(r.stage):''}
        ${r.report?scoreBadge(r.report_score):'<span class="badge badge-unanalyzed">No report</span>'}
        ${stale?'<span class="status-pill stale-pill">Stale</span>':''}
      </div>
      <span class="report-row-date">${timeAgo(r.created_at)}</span>
    </div>
  </div>`
}

function encodePreview(r) {
  try {
    return encodeURIComponent(JSON.stringify({
      id:r.id, first_name:r.first_name, last_name:r.last_name,
      country:r.country, report_score:r.report_score,
      heat_score:r.report?.heat_score,
      company_summary:(r.report?.company_summary||'').slice(0,150),
      identify_pain:(r.report?.meddpicc?.identify_pain||'').slice(0,100),
      companies:r.companies
    }))
  } catch(e) { return null }
}

// ── PIN / ARCHIVE / TRASH ─────────────────
async function togglePin() {
  if (!currentReport) return
  const newVal = !currentReport.pinned
  await sb.from('prospects').update({ pinned: newVal }).eq('id', currentReport.id)
  currentReport.pinned = newVal
  await loadReports()
  const btn = document.getElementById('rd-btn-pin')
  if (btn) btn.textContent = newVal ? '⭐ Pinned' : '☆ Pin'
}

async function quickPin(id, e) {
  e.stopPropagation()
  const r = allReports.find(x => x.id === id)
  if (!r) return
  const newVal = !r.pinned
  await sb.from('prospects').update({ pinned: newVal }).eq('id', id)
  r.pinned = newVal
  filterReports()
}

async function toggleArchive() {
  if (!currentReport) return
  const newVal = !currentReport.archived
  if (newVal) {
    const ok = await showConfirm({
      title: 'Archive this report?',
      desc: 'It will be hidden from the main list. You can restore it anytime from the "Archived" filter.',
      icon: '📦',
      okLabel: 'Archive',
      okDanger: false
    })
    if (!ok) return
  }
  await sb.from('prospects').update({ archived: newVal }).eq('id', currentReport.id)
  toast(newVal ? 'Report archived' : 'Report restored')
  await loadReports()
  showPage('reports')
}

async function softDelete() {
  if (!currentReport) return
  const name = `${currentReport.first_name} ${currentReport.last_name}`
  const ok = await showConfirm({
    title: 'Move to Trash?',
    desc: `"${name}" will be moved to trash. You can restore it from the Trash page.`,
    icon: '🗑',
    okLabel: 'Move to Trash',
    okDanger: true
  })
  if (!ok) return
  await sb.from('prospects').update({ deleted: true }).eq('id', currentReport.id)
  toast('Moved to trash')
  currentReport = null
  await loadReports()
  showPage('reports')
}

async function loadTrash() {
  const { data } = await sb.from('prospects').select('id,first_name,last_name,role,companies(name)').eq('deleted', true).eq('owner_id', currentUser.id)
  const list = data || []
  document.getElementById('trash-list').innerHTML = list.length ? list.map(p => `
    <div class="report-row">
      <div class="report-row-avatar">${initials(p.first_name+' '+p.last_name)}</div>
      <div class="report-row-info">
        <div class="report-row-name">${p.first_name} ${p.last_name}</div>
        <div class="report-row-sub">${p.role||''} ${p.companies?.name?'· '+p.companies.name:''}</div>
      </div>
      <div class="report-row-right" style="gap:6px">
        <button class="btn btn-sm" onclick="restoreReport('${p.id}',event)">↩ Restore</button>
        <button class="btn btn-sm btn-danger-ghost" onclick="permDelete('${p.id}',event)">Delete forever</button>
      </div>
    </div>`).join('') : '<div class="empty-state"><div class="empty-icon">🗑</div><div class="empty-title">Trash is empty</div></div>'
}

async function restoreReport(id, e) {
  e.stopPropagation()
  await sb.from('prospects').update({ deleted: false }).eq('id', id)
  toast('Report restored')
  await loadTrash(); await loadReports()
}

async function permDelete(id, e) {
  e.stopPropagation()
  const ok = await showConfirm({
    title: 'Delete permanently?',
    desc: 'This report will be gone forever. There is no way to recover it.',
    icon: '⚠️',
    okLabel: 'Delete Forever',
    okDanger: true
  })
  if (!ok) return
  await sb.from('prospects').delete().eq('id', id)
  toast('Report permanently deleted', 'error')
  await loadTrash()
}

function showPreviewFromEl(el) {
  try {
    const data = JSON.parse(decodeURIComponent(el.dataset.preview || '{}'))
    showPreview(el, data)
  } catch(e) {}
}

// ── KEYBOARD SHORTCUTS ────────────────────
document.addEventListener('keydown', e => {
  const tag = document.activeElement?.tagName?.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    if (e.key === 'Escape') document.activeElement.blur()
    return
  }
  if (document.getElementById('modal-confirm').style.display === 'flex') return
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); showPage('new-report') }
  if (e.key === '/')  { e.preventDefault(); const s=document.getElementById('search-reports'); if(s){showPage('reports');s.focus()} }
  if (e.key === 'Escape') { showPage('reports') }
  if (e.key === 'f' || e.key === 'F') { if (document.getElementById('page-report-detail').classList.contains('active')) toggleFocusMode() }
  if (e.key === 'q' || e.key === 'Q') { e.preventDefault(); openQuickNote() }
  if ((e.metaKey||e.ctrlKey) && e.key === 'k') { e.preventDefault(); document.getElementById('search-reports')?.focus(); showPage('reports') }
})

// ── OWNER ─────────────────────────────────
async function loadProfiles() {
  const { data } = await sb.from('profiles').select('id, full_name, email')
  allProfiles = data || []
  populateOwnerSelect()
}

function populateOwnerSelect() {
  const sel = document.getElementById('nr-owner')
  if (!sel) return
  sel.innerHTML = `<option value="${currentUser.id}">Me (${currentProfile?.full_name||currentUser.email})</option>`
    + allProfiles.filter(p => p.id !== currentUser.id).map(p =>
        `<option value="${p.id}">${p.full_name||p.email}</option>`
      ).join('')
}

/* ═══════════════════════════════════════════
   BIG UPDATE — Pipeline, Contacts, Follow-ups,
   Market Watch, Deep Research
   ═══════════════════════════════════════════ */

// ── FOLLOW-UPS ────────────────────────────
function renderFollowUpWidget() {
  const widget = document.getElementById('followup-widget')
  if (!widget) return
  const today = new Date(); today.setHours(0,0,0,0)
  const inWeek = new Date(today); inWeek.setDate(inWeek.getDate() + 7)

  const due = allReports.filter(r => {
    if (!r.next_follow_up || r.archived || r.deleted) return false
    const d = new Date(r.next_follow_up)
    return d <= inWeek
  }).sort((a,b) => new Date(a.next_follow_up) - new Date(b.next_follow_up))

  if (!due.length) { widget.style.display = 'none'; return }

  widget.style.display = 'block'
  widget.innerHTML = `
    <div class="followup-box">
      <div class="followup-title">📅 To follow up this week (${due.length})</div>
      ${due.slice(0,5).map(r => {
        const d = new Date(r.next_follow_up)
        const overdue = d < today
        return `<div class="followup-row" onclick="openReport('${r.id}')">
          <span class="followup-date ${overdue?'overdue':''}">${overdue?'⚠ Overdue':d.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}</span>
          <span class="followup-name">${r.first_name} ${r.last_name}</span>
          <span class="followup-company">${r.companies?.name||''}</span>
          ${r.stage?stagePill(r.stage):''}
        </div>`
      }).join('')}
    </div>`
}

async function updateFollowUp(date) {
  if (!currentReport) return
  await sb.from('prospects').update({ next_follow_up: date || null }).eq('id', currentReport.id)
  currentReport.next_follow_up = date
  toast(date ? 'Follow-up set for ' + new Date(date).toLocaleDateString('en-GB') : 'Follow-up cleared')
  loadReports()
}

// ── MULTI-CONTACTS ────────────────────────
let currentContacts = []

const MEDDIC_ROLES = {
  economic_buyer: { label:'Economic Buyer', color:'#8dc63f', bg:'#e8f5d0' },
  champion:       { label:'Champion',       color:'#7e22ce', bg:'#fdf4ff' },
  decision_maker: { label:'Decision Maker', color:'#0369a1', bg:'#f0f9ff' },
  influencer:     { label:'Influencer',     color:'#d97706', bg:'#fff8e1' },
  blocker:        { label:'Blocker',        color:'#dc2626', bg:'#fff1f2' },
}

async function loadContacts(prospectId) {
  const { data } = await sb.from('contacts').select('*').eq('prospect_id', prospectId).order('created_at')
  currentContacts = data || []
  renderContacts()
}

function renderContacts() {
  const el = document.getElementById('contacts-section')
  if (!el) return
  el.innerHTML = `
    <div class="rc" style="margin-top:14px">
      <div class="rc-title" style="justify-content:space-between">
        👥 Contacts (${currentContacts.length})
        <button class="btn btn-sm btn-primary" style="font-size:0.72rem;padding:4px 10px" onclick="showContactForm()">+ Add</button>
      </div>
      <div id="contact-form" style="display:none" class="contact-form">
        <div class="form-row">
          <div class="form-group"><label>Name *</label><input type="text" id="ct-name" placeholder="Jane Doe" /></div>
          <div class="form-group"><label>Job Title</label><input type="text" id="ct-role" placeholder="VP Engineering" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>MEDDIC Role</label>
            <select id="ct-meddic">
              <option value="">Select...</option>
              <option value="economic_buyer">💰 Economic Buyer</option>
              <option value="champion">🏆 Champion</option>
              <option value="decision_maker">⚖ Decision Maker</option>
              <option value="influencer">📣 Influencer</option>
              <option value="blocker">🚧 Blocker</option>
            </select>
          </div>
          <div class="form-group"><label>Email</label><input type="email" id="ct-email" placeholder="email@company.com" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Phone</label><input type="text" id="ct-phone" placeholder="+33..." /></div>
          <div class="form-group"><label>LinkedIn</label><input type="url" id="ct-linkedin" placeholder="https://linkedin.com/in/..." /></div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">
          <button class="btn btn-sm" onclick="hideContactForm()">Cancel</button>
          <button class="btn btn-sm btn-primary" onclick="saveContact()">Save Contact</button>
        </div>
      </div>
      ${currentContacts.length ? currentContacts.map(c => {
        const mr = MEDDIC_ROLES[c.meddic_role]
        return `<div class="contact-row">
          <div class="contact-avatar">${initials(c.name)}</div>
          <div class="contact-info">
            <div class="contact-name">${c.name} ${mr?`<span class="meddic-role-pill" style="background:${mr.bg};color:${mr.color}">${mr.label}</span>`:''}</div>
            <div class="contact-sub">${[c.role, c.email, c.phone].filter(Boolean).join(' · ')}</div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0">
            ${c.linkedin_url?`<a href="${c.linkedin_url}" target="_blank" class="contact-link" onclick="event.stopPropagation()">in</a>`:''}
            ${c.email?`<a href="mailto:${c.email}" class="contact-link" onclick="event.stopPropagation()">✉</a>`:''}
            <button class="contact-del" onclick="deleteContact('${c.id}')">✕</button>
          </div>
        </div>`
      }).join('') : '<div style="font-size:0.82rem;color:#999;padding:8px 0">No contacts yet. Add the Economic Buyer, Champion and other stakeholders.</div>'}
    </div>`
}

function showContactForm() { document.getElementById('contact-form').style.display = 'block' }
function hideContactForm() { document.getElementById('contact-form').style.display = 'none' }

async function saveContact() {
  const name = document.getElementById('ct-name').value.trim()
  if (!name) { toast('Name is required', 'error'); return }
  const { error } = await sb.from('contacts').insert({
    prospect_id: currentReport.id,
    name,
    role:         document.getElementById('ct-role').value,
    meddic_role:  document.getElementById('ct-meddic').value || null,
    email:        document.getElementById('ct-email').value,
    phone:        document.getElementById('ct-phone').value,
    linkedin_url: document.getElementById('ct-linkedin').value,
  })
  if (error) { toast('Error: '+error.message, 'error'); return }
  toast('Contact added')
  await loadContacts(currentReport.id)
}

async function deleteContact(id) {
  const ok = await showConfirm({ title:'Remove contact?', desc:'This contact will be removed from the prospect.', icon:'👥', okLabel:'Remove', okDanger:true })
  if (!ok) return
  await sb.from('contacts').delete().eq('id', id)
  toast('Contact removed')
  await loadContacts(currentReport.id)
}

// ── PIPELINE KANBAN ───────────────────────
const KANBAN_STAGES = [
  { id:'prospecting',   label:'Prospecting',   color:'#94a3b8' },
  { id:'qualification', label:'Qualification', color:'#f59e0b' },
  { id:'demo',          label:'Demo',          color:'#8b5cf6' },
  { id:'proposal',      label:'Proposal',      color:'#3b82f6' },
  { id:'negotiation',   label:'Negotiation',   color:'#f97316' },
  { id:'closed_won',    label:'Won',           color:'#22c55e' },
  { id:'closed_lost',   label:'Lost',          color:'#ef4444' },
]

function renderKanban() {
  const board = document.getElementById('kanban-board')
  if (!board) return
  const active = allReports.filter(r => !r.archived && !r.deleted)
  document.getElementById('pipeline-subtitle').textContent = active.length + ' reports · drag between stages'

  board.innerHTML = KANBAN_STAGES.map(stage => {
    const items = active.filter(r => (r.stage||'prospecting') === stage.id)
    return `<div class="kanban-col" data-stage="${stage.id}"
      ondragover="event.preventDefault();this.classList.add('drag-over')"
      ondragleave="this.classList.remove('drag-over')"
      ondrop="kanbanDrop(event,'${stage.id}')">
      <div class="kanban-col-header" style="border-top:3px solid ${stage.color}">
        <span class="kanban-col-title">${stage.label}</span>
        <span class="kanban-col-count">${items.length}</span>
      </div>
      <div class="kanban-col-body">
        ${items.map(r => `
          <div class="kanban-card" draggable="true"
            ondragstart="event.dataTransfer.setData('text/plain','${r.id}');this.classList.add('dragging')"
            ondragend="this.classList.remove('dragging')"
            onclick="openReport('${r.id}')">
            <div class="kanban-card-name">${r.pinned?'⭐ ':''}${r.first_name} ${r.last_name}</div>
            <div class="kanban-card-sub">${r.companies?.name||r.role||''}</div>
            <div class="kanban-card-footer">
              ${r.report?scoreBadge(r.report_score):'<span class="badge badge-unanalyzed" style="font-size:0.62rem">—</span>'}
              ${r.next_follow_up?`<span class="kanban-followup">📅 ${new Date(r.next_follow_up).toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}</span>`:''}
            </div>
          </div>`).join('')}
      </div>
    </div>`
  }).join('')
}

async function kanbanDrop(e, newStage) {
  e.preventDefault()
  document.querySelectorAll('.kanban-col').forEach(c => c.classList.remove('drag-over'))
  const id = e.dataTransfer.getData('text/plain')
  if (!id) return
  const r = allReports.find(x => x.id === id)
  if (!r || r.stage === newStage) return
  r.stage = newStage
  renderKanban()
  await sb.from('prospects').update({ stage: newStage }).eq('id', id)
  toast(`Moved to ${KANBAN_STAGES.find(s=>s.id===newStage)?.label}`)
}

// ── MARKET WATCH (detailed intelligence scan) ──
async function loadAlerts() {
  const { data } = await sb.from('market_alerts')
    .select('*, prospects(first_name, last_name, companies(name))')
    .order('created_at', { ascending: false })
    .limit(100)
  renderAlerts(data || [])
  updateAlertsBadge(data || [])
}

function updateAlertsBadge(alerts) {
  const unread = alerts.filter(a => !a.read).length
  // Sidebar badge
  const badge = document.getElementById('alerts-badge')
  if (badge) { badge.style.display = unread ? 'inline-flex' : 'none'; badge.textContent = unread }
  // Topbar badge
  const tbBadge = document.getElementById('topbar-alerts-badge')
  if (tbBadge) { tbBadge.style.display = unread ? 'inline-flex' : 'none'; tbBadge.textContent = unread }
  // Topbar bell highlight
  const tbBtn = document.getElementById('topbar-alerts-btn')
  if (tbBtn) tbBtn.style.color = unread ? '#ef4444' : ''
}

const ALERT_TYPES = {
  leadership:  { icon:'👔', label:'Leadership Change', color:'#7e22ce' },
  funding:     { icon:'💰', label:'Funding / Budget', color:'#22c55e' },
  tender:      { icon:'📄', label:'Tender / RFP', color:'#3b82f6' },
  merger:      { icon:'🤝', label:'M&A Activity', color:'#f97316' },
  tech:        { icon:'⚙', label:'Tech Project', color:'#0369a1' },
  partnership: { icon:'🔗', label:'Partnership', color:'#8b5cf6' },
  regulatory:  { icon:'⚖', label:'Regulatory', color:'#dc2626' },
  other:       { icon:'📰', label:'News', color:'#666' },
}

function renderAlerts(alerts) {
  const el = document.getElementById('alerts-list')
  if (!el) return
  if (!alerts.length) {
    el.innerHTML = `<div class="empty-state">
      <div class="empty-icon">🔔</div>
      <div class="empty-title">No alerts yet</div>
      <div class="empty-desc">Pin reports (⭐) then click "Scan Now" to run a market intelligence scan.</div>
    </div>`
    return
  }
  el.innerHTML = alerts.map(a => {
    const t = ALERT_TYPES[a.type] || ALERT_TYPES.other
    const prospectName = a.prospects ? `${a.prospects.first_name} ${a.prospects.last_name}` : ''
    const companyName = a.prospects?.companies?.name || ''
    return `<div class="alert-card ${a.read?'read':''}" onclick="markAlertRead('${a.id}')">
      <div class="alert-icon" style="background:${t.color}15;color:${t.color}">${t.icon}</div>
      <div class="alert-content">
        <div class="alert-top">
          <span class="alert-type-pill" style="background:${t.color}15;color:${t.color}">${t.label}</span>
          <span class="alert-company">${companyName} ${prospectName?'· '+prospectName:''}</span>
          <span class="alert-date">${timeAgo(a.created_at)}</span>
        </div>
        <div class="alert-title">${a.title}</div>
        ${a.detail?`<div class="alert-detail">${a.detail}</div>`:''}
        ${a.url?`<a href="${a.url}" target="_blank" class="alert-link" onclick="event.stopPropagation()">Read source ↗</a>`:''}
      </div>
      ${!a.read?'<div class="alert-unread-dot"></div>':''}
    </div>`
  }).join('')
}

async function markAlertRead(id) {
  await sb.from('market_alerts').update({ read: true }).eq('id', id)
  loadAlerts()
}

async function scanMarket() {
  const pinned = allReports.filter(r => r.pinned && !r.deleted)
  if (!pinned.length) {
    toast('Pin at least one report (⭐) to scan', 'info')
    return
  }
  const btn = document.getElementById('btn-scan-market')
  btn.disabled = true; btn.textContent = '⏳ Scanning...'
  document.getElementById('scan-progress').style.display = 'block'

  let done = 0
  for (const p of pinned) {
    document.getElementById('scan-step').textContent = `● Deep scanning ${p.companies?.name || p.first_name + ' ' + p.last_name}... (${done+1}/${pinned.length})`
    document.getElementById('scan-fill').style.width = Math.round((done+0.5)/pinned.length*100)+'%'
    try {
      const alerts = ANTHROPIC_KEY ? await scanCompanyAI(p) : await scanCompanyDemo(p)
      for (const a of alerts) {
        await sb.from('market_alerts').insert({
          prospect_id: p.id,
          type: a.type || 'other',
          title: a.title,
          detail: a.detail || '',
          url: a.url || '',
        })
      }
    } catch(e) { console.error('Scan failed for', p.id, e) }
    done++
    document.getElementById('scan-fill').style.width = Math.round(done/pinned.length*100)+'%'
  }

  document.getElementById('scan-progress').style.display = 'none'
  btn.disabled = false; btn.textContent = '⟳ Scan Now'
  toast(`Scan complete — ${pinned.length} compan${pinned.length===1?'y':'ies'} analysed`)
  loadAlerts()
}

async function scanCompanyAI(p) {
  const company = p.companies?.name || p.notes?.split('\n')[0] || ''
  const prompt = `You are a market intelligence analyst at ENENSYS Technologies (broadcast & telecom solutions).
Run a DEEP and DETAILED intelligence scan on "${company}" (${p.companies?.country||p.country||''}, sector: ${p.companies?.sector||p.vertical||''}).

Search the web extensively for VERY RECENT information (last 3 months priority, max 6 months) on ALL of these dimensions:
1. LEADERSHIP: new CEO/CTO/CIO/VP appointments, departures, reorganisations
2. FUNDING: fundraising, budget announcements, capex plans, financial results
3. TENDERS: public RFPs, tenders, procurement notices related to broadcast/telecom/network infrastructure
4. M&A: mergers, acquisitions, divestitures, joint ventures
5. TECH PROJECTS: network upgrades, 5G rollouts, broadcast migrations, infrastructure modernisation announcements
6. PARTNERSHIPS: new vendor partnerships, technology alliances (especially with ENENSYS competitors: Qualcomm, Ericsson, Ateme, Harmonic)
7. REGULATORY: spectrum auctions, regulatory changes affecting their operations, compliance deadlines

For EACH relevant finding, be SPECIFIC: include names, dates, amounts, sources.
Assess the SALES IMPLICATION for ENENSYS for each finding.

Reply ONLY with a valid JSON array (no markdown). Each item:
{"type":"leadership|funding|tender|merger|tech|partnership|regulatory","title":"Specific headline with names/numbers","detail":"2-3 sentences: what happened + why it matters for ENENSYS sales + recommended action","url":"source url if available"}

If genuinely nothing relevant found, return [].`

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method:'POST',
    headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01','anthropic-beta':'web-search-2025-03-05'},
    body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:2500,tools:[{type:'web_search_20250305',name:'web_search'}],messages:[{role:'user',content:prompt}]})
  })
  const d = await res.json()
  let t = ''; for (const b of d.content||[]) if (b.type==='text') t+=b.text
  const c = t.replace(/```json|```/g,'').trim()
  try { return JSON.parse(c) } catch { 
    try { return JSON.parse(c.match(/\[[\s\S]*\]/)[0]) } catch { return [] }
  }
}

async function scanCompanyDemo(p) {
  await new Promise(r => setTimeout(r, 1200))
  const company = p.companies?.name || 'this company'
  return [
    { type:'tech', title:`⚠ Demo scan — ${company}`, detail:`Add your ANTHROPIC_KEY in script.js to run real market intelligence scans with live web search. The real scan covers: leadership changes, funding, tenders/RFPs, M&A, tech projects, partnerships and regulatory changes — with sales implications for each finding.`, url:'' },
  ]
}
