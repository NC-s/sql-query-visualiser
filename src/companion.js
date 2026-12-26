// Guided walkthrough, design notes and accessible keyboard help.
;(() => {
  const q = selector => document.querySelector(selector)
  const fire = selector => q(selector).click()
  const setField = (selector, value, type = 'input') => {
    const field = q(selector)
    field.value = String(value)
    field.dispatchEvent(new Event(type, { bubbles: true }))
  }
  const cn = () => document.documentElement.lang.startsWith('zh')
  const t = pair => pair[Number(cn())]
  const icons = {
    load:'M7 4H5a2 2 0 0 0-2 2v14h18V6a2 2 0 0 0-2-2h-2 M9 2h6v4H9z M12 9v7m-3-3 3 3 3-3',
    play:'M7 4 20 12 7 20Z', pause:'M8 5V19 M16 5V19',
    notes:'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h3',
    keyboard:'M2 5h20v14H2z M6 9h.1 M10 9h.1 M14 9h.1 M18 9h.1 M6 12h.1 M10 12h.1 M14 12h.1 M18 12h.1 M8 15h8',
    close:'M6 6l12 12M6 18 18 6', left:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7',
    replay:'M4 4v6h6M4.6 9A8 8 0 1 1 5 16'
  }
  const anchor = '.mast'
  const shortcuts = [
    [' ','Space',['Replay page access','重播頁面讀取'],()=>fire('#replay')],
    ['arrowleft','←',['Reduce minimum by HK$10','最低金額減 HK$10'],()=>shift(-10)],
    ['arrowright','→',['Raise minimum by HK$10','最低金額加 HK$10'],()=>shift(10)],
    ['c','C',['Compare access plans','比較執行計劃'],()=>fire('#showCompare')]
  ]
  function shift(n){setField('#minimum',Number(q('#minimum').value)+n)}
  const question = ['Why can a narrow index cost more than a scan?','為何較窄的索引可能比全表掃描讀取更多次？']
  const notes = [
    [['Why it matters','實際影響'],['A branch needs the same order IDs after a query change. Compare the result set before judging the cost.','分店對帳需要取回相同的訂單編號。先核對結果集，再比較查詢成本。']],
    [['Design decision','設計取捨'],['With branch first, the index can seek to the branch and then scan a range of totals. Including order_id avoids a trip to the heap for every match, at the cost of a wider index to maintain.','以分店為首個索引鍵，再按金額搜尋範圍。加入 order_id 可免去逐筆回表，但要維護較闊的索引。']],
    [['How to verify','驗證方法'],['Run the Mong Kok preset at HK$910. The model counts each page once. The recorded SQL Server plan includes repeated reads and shows 5 seek reads plus 712 RID lookup reads.','試用旺角 HK$910 案例。模型每頁只計一次。SQL Server 實測計入重複讀取，索引搜尋 5 次，另有 712 次 RID 回表讀取。']],
    [['Limits','限制'],['These captures use synthetic orders and one database layout. Logical reads alone cannot predict latency. Compare runtime under your workload and check the extra writes.','實測來自合成訂單及一種資料配置。單靠邏輯讀取次數無法預測延遲，還要量度實際工作負載下的執行時間及額外寫入。']]
  ]
  function example(minimum,cover=false) {
    fire(cover ? '[data-preset="seek"]' : '[data-preset="lookup"]')
    setField('#minimum',minimum)
  }
  const steps = [
    [['Same 4,027 orders','同樣 4,027 筆訂單'],['At HK$500, the scan touches 256 pages. A covering index needs only 36 in this model.','門檻為 HK$500。全表掃描觸及 256 頁，覆蓋索引在模型中只需 36 頁。'],()=>{example(500,true);return '.score'}],
    [['Remove the order ID','移除訂單編號'],['Without order_id in the index, each match needs a lookup. Together the index and table touch 292 distinct pages.','索引沒有 order_id，每筆訂單都要回表。索引與資料表合共觸及 292 個不同頁面。'],()=>{example(500);return '#visual'}],
    [['Find the crossover','尋找交叉點'],['Raise the minimum from HK$900 to HK$910. The narrow index drops from 257 to 253 pages, just below a scan.','門檻由 HK$900 增至 HK$910。非覆蓋索引觸及的頁數由 257 降至 253，剛好低於全表掃描。'],()=>{example(910);return '#crossing'}],
    [['Check SQL Server','核對 SQL Server'],['At HK$910, SQL Server recorded 717 logical reads for the narrow index and 90 for a scan. Repeated reads count.','HK$910 實測中，非覆蓋索引有 717 次邏輯讀取，全表掃描有 90 次。重複讀取亦要計算。'],()=>{example(910);fire('#recordCards button:nth-child(2)');return '#recordings'}],
    [['Cover the query','覆蓋查詢欄位'],['The covering plan returned the same 712 orders with 6 logical reads. Check write cost before adding the index.','覆蓋索引以 6 次邏輯讀取傳回相同的 712 筆訂單。建立索引前，還要比較寫入成本。'],()=>{example(910,true);fire('#recordCards button:nth-child(3)');return '#recordCards'}]
  ]
  const create = (tag, cls, parent, text) => {
    const element = document.createElement(tag)
    element.className = cls
    if (text != null) element.textContent = text
    if (parent) parent.append(element)
    return element
  }
  const bar = create('div','nc-bar')
  bar.setAttribute('data-companion','')
  q(anchor).after(bar)
  const dialog = create('dialog','nc-dialog',document.body)
  dialog.setAttribute('aria-labelledby','ncHeading')
  const head = create('div','nc-top',dialog)
  const heading = create('h2','',head)
  heading.id = 'ncHeading'
  const content = create('div','nc-body',dialog)
  const tour = create('aside','nc-transport',document.body)
  tour.hidden = true
  const progress = create('div','nc-progress',tour)
  progress.setAttribute('aria-hidden','true')
  const bars = steps.map(() => create('span','',progress))
  const caption = create('div','nc-caption',tour)
  caption.setAttribute('aria-live','polite')
  caption.setAttribute('aria-atomic','true')
  const title = create('b','',caption)
  const explanation = create('p','',caption)
  const tray = create('div','nc-player',tour)
  const labels = new Map()
  function label(button, icon, pair, show) {
    const value = t(pair)
    button.title = value
    button.setAttribute('aria-label',value)
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[icon]+'"/></svg>'
    if (show) create('span','',button,value)
    if (button.id==='engineeringNotes') create('span','nc-short',button,t(['Notes','工程筆記']))
    if (button.id==='loadSetup') create('span','nc-short',button,t(['Load setup','載入設定']))
  }
  function control(parent,id,icon,pair,handler,show=false) {
    const button = create('button','',parent)
    button.id = id
    button.type = 'button'
    button.onclick = handler
    if(pair) labels.set(button,[icon,pair,show])
    return button
  }
  const notesTitle = ['Engineering notes','工程筆記']
  const keysTitle = ['Keyboard shortcuts','鍵盤快捷鍵']
  const trigger = control(bar,'quickTour','play',['30s tour','30 秒導覽'],()=>start(0),true)
  trigger.setAttribute('aria-controls','tourPanel')
  trigger.setAttribute('aria-expanded','false')
  tour.id = 'tourPanel'
  control(bar,'engineeringNotes','notes',notesTitle,()=>showHelp(false),true)
  // Offline recipients paste only settings. Never navigate to a pasted address.
  const loadTitle = ['Load setup','載入設定']
  const fields = new Set('lang scenario branch min key cover size skew operation batch extras step pin view section capture plan planA planB page zoom'.split(' '))
  const scenarios = new Set('seek prefix lookup filter reversed writes custom'.split(' '))
  function setupQueryFromText(value) {
    const raw = value.trim()
    if (!raw.startsWith('?') || raw.length > 2048 || raw.includes('#')) return
    const params = new URLSearchParams(raw)
    if (!params.size) return
    for (const [key, setting] of params) {
      if (!fields.has(key) || params.getAll(key).length !== 1 ||
          !/^[A-Za-z0-9_.,+-]{1,80}$/.test(setting)) return
    }
    if (params.has('scenario') && !scenarios.has(params.get('scenario'))) return
    if (params.has('lang') && !['zh-Hant','zh','en'].includes(params.get('lang'))) return
    return '?' + params
  }
  function loadSetup() {
    if (!tour.hidden) stop(false)
    heading.textContent = t(loadTitle)
    content.replaceChildren()
    const form = create('form','nc-load',content)
    const fieldLabel = create('label','',form,t(['Paste settings from Copy setup','貼上從「複製設定」取得的內容']))
    fieldLabel.htmlFor = 'setupText'
    const field = create('textarea','',form)
    field.id = 'setupText'
    field.rows = 3
    field.placeholder = '?scenario=lookup&min=910&section=recorded'
    field.spellcheck = false
    field.autocomplete = 'off'
    field.setAttribute('autocapitalize','off')
    field.setAttribute('aria-describedby','setupHint setupError')
    const error = create('p','nc-invalid',form)
    error.id = 'setupError'
    error.setAttribute('role','alert')
    const hint = create('p','nc-footnote',form,t([
      'This reloads the file and clears imported execution plans. Only the pasted settings are restored.',
      '這會重新開啟檔案並清除已匯入的執行計劃，只還原貼上的設定。'
    ]))
    hint.id = 'setupHint'
    const apply = create('button','',form,t(['Load and restart','載入並重新開始']))
    apply.type = 'submit'
    field.oninput = () => {
      error.textContent = ''
      field.removeAttribute('aria-invalid')
    }
    form.onsubmit = e => {
      e.preventDefault()
      const query = setupQueryFromText(field.value)
      if (!query) {
        field.setAttribute('aria-invalid','true')
        error.textContent = t(['Use a setup beginning with ? from this demo.','請貼上這個示範產生、以 ? 開頭的設定。'])
        field.focus()
        return
      }
      location.search = query
    }
    dialog.showModal()
    field.focus()
  }
  if (location.protocol === 'file:') {
    const load = control(bar,'loadSetup','load',loadTitle,loadSetup,true)
    load.setAttribute('aria-haspopup','dialog')
  }
  control(bar,'keyHelp','keyboard',keysTitle,()=>showHelp(true),true)
  control(head,'ncClose','close',['Close','關閉'],()=>dialog.close())
  const previous = control(tray,'tourBack','left',['Previous step','上一步'],()=>move(-1))
  const pause = control(tray,'tourPause',null,null,toggle,true)
  const next = control(tray,'tourNext','right',['Next step','下一步'],()=>move(1))
  control(tray,'tourExit','close',['End tour','結束導覽'],()=>stop(true))
  const keys = [
    ...shortcuts.filter(([key])=>key!==' ' || !matchMedia('(prefers-reduced-motion: reduce)').matches),
    ['t','T',['Start the tour','開始導覽'],()=>start(0)],
    ['n','N',notesTitle,()=>showHelp(false)],
    ['l','L',['Copy setup','複製設定'],()=>fire('#share')],
    ['r','R',['Reset the experiment','重設實驗'],()=>fire('#reset')],
    ['?','?',keysTitle,()=>showHelp(true)]
  ]
  for (const [id,key] of [['quickTour','T'],['engineeringNotes','N'],['share','L'],['keyHelp','?']]) {
    q('#'+id).setAttribute('aria-keyshortcuts',key)
  }
  let shortcutsEnabled = true
  function showHelp(isKeys) {
    if(!tour.hidden) stop(false)
    heading.textContent = t(isKeys ? keysTitle : notesTitle)
    content.replaceChildren()
    if (isKeys) {
      const option = create('label','nc-check',content)
      const enabled = create('input','',option)
      enabled.type = 'checkbox'
      enabled.id = 'ncShortcuts'
      enabled.checked = shortcutsEnabled
      enabled.onchange = () => {shortcutsEnabled=enabled.checked}
      create('span','',option,t(['Enable shortcuts on this page','啟用本頁快捷鍵']))
      const rows = keys.concat([['','Esc',['Exit tour or close notes','結束導覽或關閉視窗']]])
      for (const [,key,name] of rows){
        const row = create('div','nc-keyline',content)
        create('span','',row,t(name))
        create('kbd','',row,key.trim())
      }
      create('p','nc-footnote',content,t(['During the tour, use Space to pause or resume and the arrow keys to move between steps. Form controls keep their own keyboard behaviour.','導覽時按空白鍵暫停或繼續，左右鍵切換步驟。操作表單時保留原有按鍵功能。']))
    } else {
      create('h3','',content,t(question))
      for (const [name,body] of notes){
        create('h4','',content,t(name))
        create('p','',content,t(body))
      }
    }
    dialog.showModal()
  }
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return
    const box = dialog.getBoundingClientRect()
    if(e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close()
  })
  let index=0, elapsed=0, clock=0, handle=0, target=null, playing=false, done=false
  const quiet = matchMedia('(prefers-reduced-motion: reduce)')
  const duration = 30000 / steps.length
  function draw() {
    const [name,detail] = steps[index]
    title.textContent = (index+1)+' / '+steps.length+'   ·   '+t(name)
    explanation.textContent = t(detail)
    previous.disabled = index===0
    next.disabled = index===steps.length-1
    if(done) label(pause,'replay',['Replay','重播'],true)
    else if(playing) label(pause,'pause',['Pause','暫停'],true)
    else label(pause,'play',['Resume','繼續'],true)
    bars.forEach((el,n)=>el.style.setProperty('--played',n<index?1:n===index?elapsed/duration:0))
  }
  function translate() {
    labels.forEach((args,button)=>label(button,...args))
    tour.setAttribute('aria-label',t(['Guided tour','互動導覽']))
    trigger.title = t(['Load a guided example in the lab','載入示範案例並開始導覽'])
    if(!tour.hidden) {
      draw()
      requestAnimationFrame(follow)
    }
  }
  new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
  translate()
  function frame(now) {
    if (!playing) return
    elapsed = Math.min(duration,elapsed + Math.max(now-clock,0))
    clock = now
    if (elapsed >= duration) {
      if(index+1<steps.length) return start(index+1)
      playing=false
      done=true
      draw()
      return
    }
    if(!quiet.matches)
      bars[index].style.setProperty('--played',elapsed/duration)
    handle = requestAnimationFrame(frame)
  }
  function follow() {
    if(tour.hidden || !target) return
    const space = innerHeight - tour.getBoundingClientRect().top + 18
    document.body.style.setProperty('--tour-clearance',space+'px')
    const bounds = target.getBoundingClientRect()
    const room = Math.max(0,window.innerHeight-space)
    const offset = Math.max(16,(room-bounds.height)/2)
    window.scrollTo({top:scrollY+bounds.top-offset,behavior:'instant'})
  }
  function start(n,auto=true) {
    cancelAnimationFrame(handle)
    index=n
    done=false
    playing=auto
    elapsed=0
    target?.classList.remove('nc-highlight')
    const opening=tour.hidden
    tour.hidden=false
    trigger.setAttribute('aria-expanded','true')
    document.body.classList.add('nc-touring')
    target=q(steps[index][2]())
    target?.classList.add('nc-highlight')
    draw()
    if(opening || !tour.contains(document.activeElement) || document.activeElement.disabled)
      pause.focus({preventScroll:true})
    follow()
    clock=performance.now()
    if(playing) handle=requestAnimationFrame(frame)
  }
  function move(delta) {
    const dest=index+delta
    if(dest>=0 && dest<steps.length) start(dest,false)
  }
  function toggle() {
    if(done) return start(0)
    playing=!playing
    cancelAnimationFrame(handle)
    if(playing) {
      clock=performance.now()
      handle=requestAnimationFrame(frame)
    }
    draw()
  }
  function stop(restore) {
    cancelAnimationFrame(handle)
    playing=false
    target?.classList.remove('nc-highlight')
    target=null
    tour.hidden=true
    trigger.setAttribute('aria-expanded','false')
    document.body.classList.remove('nc-touring')
    document.body.style.removeProperty('--tour-clearance')
    if(restore) {
      const nearest = document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('section,article')
      const focus = nearest || trigger
      if(focus!==trigger && !focus.hasAttribute('tabindex')) {
        focus.setAttribute('tabindex','-1')
        focus.addEventListener('blur',()=>focus.removeAttribute('tabindex'),{once:true})
      }
      focus.focus({preventScroll:true})
    }
  }
  const resize = new ResizeObserver(()=>{ if (!tour.hidden) follow() })
  resize.observe(tour)
  window.addEventListener('resize',follow)
  document.addEventListener('visibilitychange',()=>{if(document.hidden && playing)toggle()})
  document.addEventListener('click', e=>{
    if(!tour.hidden && e.isTrusted && !tour.contains(e.target) && !e.target.closest('#en,#zh')) stop(false)
  },true)
  document.addEventListener('input', e=>{if(!tour.hidden && e.isTrusted)stop(false)},true)
  document.addEventListener('keydown', e=>{
    if(e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || q('dialog[open]')) return
    const key=e.key.toLowerCase()
    if(!tour.hidden && key==='escape') { e.preventDefault();stop(true);return }
    if(!shortcutsEnabled || (e.shiftKey && key!=='?')) return
    if(e.target.isContentEditable || e.target.closest('input,select,textarea,[role=slider],[role=grid],[role=tab],[role=application]')) return
    if(!tour.hidden){
      if(key==='arrowright' || key==='arrowleft') { e.preventDefault();move(key==='arrowright'?1:-1) }
      else if(key===' ' && (!e.target.closest('button,a,summary') || e.target===pause)) {
        e.preventDefault()
        if(!e.repeat) toggle()
      }
      return
    }
    if((key===' ' && e.target.closest('button,a,summary')) || (key.startsWith('arrow') && e.target.closest('[tabindex="0"]'))) return
    const entry=keys.find(row=>row[0]===key)
    if(!entry) return
    e.preventDefault()
    if(!e.repeat || key.startsWith('arrow')) entry[3]()
  })
})()
