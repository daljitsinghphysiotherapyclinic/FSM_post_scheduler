import './style.css';
import {channels, statuses, formats, indiaDate, weekStart, dateShift, formatDate, makeOccurrences, postStatus, sortPosts} from './model.js';
import {supabase, loadData, savePosts, removePost, addMedia, mediaUrl, instagramAction, instagramJobs, resolveInstagramReview} from './data.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const navigation = [
  ['Dashboard','grid'],['Calendar','calendar'],['Queue','layers'],['Media Library','image'],
  ['Social Accounts','users'],['Analytics','chart'],['Settings','settings'],
];
const paths = {
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  calendar:'M8 3v4m8-4v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  layers:'m12 3 9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  image:'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M4 17l5-5 4 4 3-3 4 4 M9 8h.01',
  users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm4-4a4 4 0 0 1 0 8',
  chart:'M3 3v18h18 M7 16l4-5 4 2 6-7',
  settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M9 3h6l1 3 3 1 2 4-2 3v3l-4 3h-3l-3 1-4-3v-3l-2-3 2-4 3-1z',
  plus:'M12 5v14M5 12h14', search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 5 5',
  left:'m15 18-6-6 6-6',right:'m9 18 6-6-6-6',clock:'M12 6v6l4 2m5-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  send:'m22 2-7 20-4-9-9-4 20-7zm0 0L11 13',doc:'M6 3h8l4 4v14H6z M13 3v6h5M9 14h6m-6 3h6',
  alert:'M10 4 2 19h20L14 4a2 2 0 0 0-4 0z M12 9v4m0 3h.01',
  x:'m6 6 12 12M18 6 6 18', bolt:'m13 2-9 12h7l-1 8 10-12h-7l1-8z',
  upload:'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4', edit:'m4 16-1 5 5-1L20 8l-4-4z M14 6l4 4',
  check:'m4 12 5 5L20 6', globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M3 12h18 M12 3a18 18 0 0 1 0 18 18 18 0 0 1 0-18',
  play:'m8 4 13 8-13 8z',
};
const icon = (name,size=19) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] ?? paths.grid}"/></svg>`;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state = {page:'Dashboard', user:null, data:{posts:[],media:[]}, calendar:'Week', day:new Date(),
  instagram:null, instagramJobs:new Map(), filter:'All', query:'', loading:false, error:'', authReady:!supabase};
let loadVersion = 0;
let toastTimer;
let activeObjectUrl;
let activeDialog = '';
let mutating = false;
const route = () => { const name = decodeURIComponent(location.hash.slice(1)); return navigation.some(item => item[0] === name) ? name : 'Dashboard'; };
try { state.page = route(); } catch { /* Use dashboard for malformed links. */ }

function channelBadge(channel, full = false) {
  const c = channels[channel];
  return c ? `<span class="channel ${full?'full':''}" style="--channel:${c.color}" title="${c.name}"><b>${c.short}</b>${full ? c.name : ''}</span>` : '';
}
const statusBadge = status => `<span class="status status-${status.toLowerCase()}"><i></i>${status}</span>`;
const findPost = id => state.data.posts.find(p => p.id === id);
const findMedia = id => state.data.media.find(m => m.id === id);
const fmtDay = date => formatDate(date, {month:'short',day:'numeric'});
const fmtTime = date => formatDate(date,{hour:'numeric',minute:'2-digit'});
const fmtLong = date => `${fmtDay(date)} · ${fmtTime(date)} IST`;
const brand = `<span class="brand-icon">${icon('bolt',22)}</span><span class="wordmark"><strong>F<span>$</span>M</strong><small>Post Scheduler</small></span>`;
const navButton = ([name,symbol]) => `<a class="nav-link ${name===state.page?'selected':''}" href="#${encodeURIComponent(name)}" ${name===state.page?'aria-current="page"':''}>${icon(symbol)}<span>${name}</span></a>`;
const button = (label, action, ico, cls='liquid', extra='') => `<button type="button" class="${cls}" data-action="${action}" ${extra}>${ico?icon(ico,17):''}${label}</button>`;
function announce(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4700);
}
function noItems(message) { return `<p class="empty">${escape(message)}</p>`; }
function counts(posts = state.data.posts) {
  return Object.fromEntries(statuses.map(status => [status, posts.filter(post => postStatus(post) === status).length]));
}
function summary() {
  const total = counts();
  return `<div class="metrics">${[['Scheduled','calendar','teal'],['Published','send','mint'],['Draft','doc','sky'],['Failed','alert','gold']]
    .map(([status,symbol,color]) => `<button class="glass metric ${color}" data-action="filter" data-value="${status}"><span class="metric-icon">${icon(symbol,22)}</span><span><small>${status === 'Draft' ? 'Drafts' : status}</small><strong>${total[status]}</strong></span></button>`).join('')}</div>`;
}
function art(media) {
  if (!media) return `<span class="art generic">${icon('image',27)}</span>`;
  if (!media.theme) return `<span class="art generic">${icon(media.type.startsWith('video')?'play':'image',29)}</span>`;
  return `<span class="art art-${media.theme}"><span class="art-line">F$M STUDIO</span><strong>${escape(media.name)}</strong><span class="art-accent"></span></span>`;
}
function mediaCards(limit = Infinity) {
  const items = state.data.media.slice(0,limit);
  return items.length ? `<div class="media-grid">${items.map(m => `<button class="media-card" data-action="media" data-id="${escape(m.id)}">${art(m)}<span>${escape(m.name)}</span></button>`).join('')}</div>` : noItems('Upload an image or video to get started.');
}
function panel(title,symbol,content,action='', cls='') {
  return `<section class="glass panel ${cls}"><div class="panel-head"><h2>${icon(symbol)}${title}</h2>${action}</div>${content}</section>`;
}
function instagramDelivery(post) {
  if (!post.channels.includes('instagram') || !post.scheduled_at) return '';
  if (!post.instagram_auto) return 'Instagram · Manual';
  const job=state.instagramJobs.get(post.id);
  const labels={queued:'Automatic',processing:'Preparing Reel',publishing:'Confirming delivery',
    published:'Published automatically',failed:'Automatic delivery failed',review:'Needs review'};
  return 'Instagram · '+(labels[job?.state] ?? 'Automatic');
}
function queueList(posts, label) {
  return posts.length ? `<div class="queue-list">${posts.map(post => `<button class="queue-row" data-action="edit" data-id="${escape(post.id)}">
    <span class="row-icon">${icon(post.format==='Reel'?'play':post.format==='Image'?'image':'doc',17)}</span>
    <span class="row-name"><strong>${escape(post.title)}</strong><small>${post.scheduled_at?fmtLong(post.scheduled_at):'Unscheduled draft'}${instagramDelivery(post)?' · '+instagramDelivery(post):''}</small></span>
    <span class="row-channels">${post.channels.map(channel => channelBadge(channel)).join('')}</span>${statusBadge(postStatus(post))}${icon('right',15)}
  </button>`).join('')}</div>` : noItems(label);
}
function calendarDays(month) {
  if (!month) return Array.from({length:7},(_,i) => dateShift(new Date(weekStart(state.day)),i));
  const first = indiaDate(state.day).slice(0,7) + '-01T00:00+05:30';
  const start = weekStart(new Date(first));
  return Array.from({length:42},(_,i) => dateShift(new Date(start),i));
}
function calendarBoard(compact = false) {
  const month = !compact && state.calendar === 'Month';
  const days = calendarDays(month);
  const today = indiaDate().slice(0,10);
  const monthKey = indiaDate(state.day).slice(0,7);
  const label = month ? formatDate(state.day,{month:'long',year:'numeric'}) : `${fmtDay(days[0])} – ${fmtDay(days.at(-1))}`;
  const groups = new Map();
  for (const post of sortPosts(state.data.posts)) {
    if (!post.scheduled_at) continue;
    const key = indiaDate(new Date(post.scheduled_at)).slice(0,10);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(post);
  }
  return `<div class="calendar-controls">
    <div class="period">${button('', 'prev', 'left', 'liquid icon-button','aria-label="Previous period"')}<strong>${label}</strong>${button('', 'next', 'right','liquid icon-button','aria-label="Next period"')}</div>
    <div class="calendar-tools">${button('Today','today',null,'liquid small')}${compact?'':`<div class="segments" aria-label="Calendar view">${['Week','Month'].map(v => button(v,'calendarMode',null,'',`data-value="${v}" aria-pressed="${state.calendar===v}"`)).join('')}</div>`}</div>
  </div>
  <div class="calendar-board ${month?'month':''}">${days.map(day => {
    const key = indiaDate(day).slice(0,10);
    const dayPosts = groups.get(key) ?? [];
    return `<div class="calendar-day ${key===today?'current':''} ${month&&!key.startsWith(monthKey)?'other-month':''}">
      <button class="day-label" data-action="compose" data-date="${key}" aria-label="New post on ${fmtDay(day)}"><span>${formatDate(day,{weekday:'short'})}</span><b>${Number(key.slice(-2))}</b></button>
      <div class="day-posts">${dayPosts.map(p => `<button class="calendar-post" data-action="edit" data-id="${escape(p.id)}" style="--chip:${channels[p.channels[0]]?.color ?? '#91e7ce'}"><span>${fmtTime(p.scheduled_at)}</span><strong>${escape(p.title)}</strong></button>`).join('')}</div>
    </div>`;
  }).join('')}</div>`;
}
function chartView() {
  const days = Array.from({length:7},(_,i)=>dateShift(new Date(weekStart(state.day)), i));
  const values = days.map(day => state.data.posts.filter(p => p.scheduled_at &&
    indiaDate(new Date(p.scheduled_at)).slice(0,10)===indiaDate(day).slice(0,10)).length);
  const max = Math.max(...values, 1);
  return `<div class="chart-area" role="img" aria-label="${days.map((day,i)=>`${fmtDay(day)}: ${values[i]} posts`).join(', ')}">
    ${days.map((day,i)=>`<div class="bar-item"><span>${values[i]}</span><i style="--bar:${values[i]/max*100}%"></i><small>${formatDate(day,{weekday:'short'})}</small></div>`).join('')}
  </div><p class="meta">Planned posts · ${fmtDay(days[0])} – ${fmtDay(days.at(-1))}</p>`;
}
function dashboard() {
  const next = sortPosts(state.data.posts).filter(p=>postStatus(p)==='Scheduled').slice(0,4);
  const cover = state.data.media.find(m => m.theme);
  return `${summary()}
    <div class="dashboard-grid">
      ${panel('Content calendar','calendar',calendarBoard(true),`<a class="text-link" href="#Calendar">Full calendar</a>`,'calendar-panel')}
      ${panel('Quick compose','edit',`<div class="compose-cover">${art(cover)}<span class="floating-badge">${icon('bolt',14)} Create once</span></div><div class="quick-formats">${formats.map(format=>button(format,'compose',format==='Reel'?'play':format==='Image'?'image':'doc','liquid small',`data-format="${format}"`)).join('')}</div><p class="quick-copy">Write one caption, choose your channels and plan the next release.</p>${button('Create a post','compose','plus','primary wide')}`,'','compose-panel')}
      ${panel('Publishing queue','layers',queueList(next,'Nothing in the queue yet.'),`<a class="text-link" href="#Queue">View queue</a>`,'queue-panel')}
      ${panel('Media library','image',mediaCards(4),`<a class="text-link" href="#Media%20Library">View all</a>`,'media-panel')}
      ${panel('Weekly activity','chart',chartView(),`<a class="text-link" href="#Analytics">Analytics</a>`,'activity-panel')}
    </div>`;
}
function connectedInstagram() {
  return state.instagram?.account && Date.parse(state.instagram.account.expires_at)>Date.now();
}
function accountView() {
  const account=state.instagram?.account;
  const igStatus=connectedInstagram() ? '@'+account.username+' · Connected' :
    !state.user ? 'Sign in to connect' : state.instagram?.configured ? (account?'Reconnect required':'Disconnected') : 'Automatic setup pending';
  const controls=state.instagram?.configured ? connectedInstagram()
    ? button('Disconnect','instagramDisconnect',null,'liquid small')
    : button(account?'Reconnect Instagram':'Connect Instagram','instagramConnect','bolt','primary')
    : `<a class="liquid" target="_blank" rel="noopener noreferrer" href="${channels.instagram.url}">Open Instagram</a>`;
  return panel('Publishing destinations','users', `<p class="section-copy">Connect a professional Instagram account to automatically publish selected Reels. Other channels use manual publishing.</p>
    <div class="account-list">${Object.entries(channels).map(([id, c]) => `<div>${channelBadge(id,true)}<span class="status status-draft"><i></i>${id==='instagram'?escape(igStatus):'Manual publishing'}</span>${id==='instagram'?controls:`<a class="liquid" target="_blank" rel="noopener noreferrer" href="${c.url}">Open platform</a>`}</div>`).join('')}</div>`);
}
function queueView() {
  const search = state.query.toLowerCase().trim();
  const posts = sortPosts(state.data.posts).filter(p => (state.filter === 'All' || postStatus(p) === state.filter) &&
    (!search || [p.title,p.caption,...p.channels.map(c=>channels[c].name)].some(v=>v.toLowerCase().includes(search))));
  return panel('Publishing queue','layers',`<div class="filters">${['All',...statuses].map(s=>button(s,'filter',null,'liquid small '+(state.filter===s?'on':''),`data-value="${s}" aria-pressed="${state.filter===s}"`)).join('')}</div>
    <div class="queue-results">${queueList(posts, 'No posts match this view.')}</div>`,
    state.query?button('Clear search','clearSearch',null,'liquid small'):'');
}
function settingsView() {
  return panel('Workspace settings','settings',`<dl class="settings-list"><div><dt>Workspace</dt><dd>${state.user?escape(state.user.email):'Clinic content studio · Sample workspace'}</dd></div><div><dt>Scheduling time zone</dt><dd>Asia/Kolkata (IST)</dd></div><div><dt>Data storage</dt><dd>${state.user?'Supabase authenticated workspace':'Sample workspace · this browser'}</dd></div><div><dt>Delivery</dt><dd>Automatic Instagram Reels when connected. Manual publishing for other channels.</dd></div></dl>${supabase?button(state.user?'Sign out':'Sign in',state.user?'signout':'signin','users','primary'):''}`);
}
function renderPage() {
  if (!state.authReady || state.loading) return panel('Loading workspace','clock',noItems('Loading your posts and media…'));
  if (state.error) return panel('Workspace unavailable','alert',noItems(state.error),button('Retry','reload',null,'liquid'));
  switch (state.page) {
    case 'Calendar': return panel('Content calendar','calendar',calendarBoard());
    case 'Queue': return queueView();
    case 'Media Library': return panel('Media library','image',`<p class="section-copy">Images and videos you can reuse in scheduled posts.</p>${mediaCards()}`,button('Upload media','upload','upload','primary'));
    case 'Social Accounts': return accountView();
    case 'Analytics': return `${summary()}${panel('Weekly publishing activity','chart',`<p class="section-copy">Counts reflect posts in your scheduler and the delivery results you record.</p>${chartView()}`,`<div class="period">${button('', 'prev','left','liquid icon-button','aria-label="Previous week"')}${button('', 'next','right','liquid icon-button','aria-label="Next week"')}</div>`)}`;
    case 'Settings': return settingsView();
    default: return dashboard();
  }
}
const headings = {
  Dashboard:['Publishing workspace','Post Scheduler','Plan, organize and track your social content in one workspace.'],
  Calendar:['Publishing workspace','Content calendar','See what goes out and when. All times are in IST.'],
  Queue:['Publishing workspace','Publishing queue','Manage drafts, scheduled posts and delivery results.'],
  'Media Library':['Content assets','Media library','Upload once and reuse your creative across posts.'],
  'Social Accounts':['Publishing destinations','Social accounts','Manage the channels you publish to.'],
  Analytics:['Publishing reports','Analytics','Track scheduling activity and recorded publishing outcomes.'],
  Settings:['Workspace preferences','Settings','Review your account and scheduling settings.'],
};
function render() {
  const [kicker,title,description] = headings[state.page];
  app.innerHTML = `<div class="shell">
    <aside class="sidebar glass"><a class="brand" href="#Dashboard" aria-label="F dollar M Post Scheduler dashboard">${brand}</a>
      <div class="workspace"><span class="workspace-icon">F</span><span><strong>${state.user?'My workspace':'Clinic content studio'}</strong><small>${state.user?'Private workspace':'Sample workspace'}</small></span></div>
      <nav aria-label="Main navigation">${navigation.map(navButton).join('')}</nav>
      <div class="sidebar-foot"><span class="live-dot"></span>${state.user?'Cloud workspace':'Sample data saved on this device'}<small>Asia/Kolkata · IST</small></div>
    </aside>
    <main>
      <header class="topbar"><a class="brand mobile-brand" href="#Dashboard">${brand}</a>
        <form id="search-form" role="search" class="search liquid">${icon('search',17)}<input name="query" type="search" placeholder="Search posts…" aria-label="Search posts" maxlength="100" value="${escape(state.query)}"></form>
        <div class="top-actions">${supabase&&!state.user?button('Sign in','signin','users','liquid'):button(state.user?escape(state.user.email.split('@')[0]):'Sample workspace','settings','users','liquid workspace-button')}${button('New post','compose','plus','primary')}</div>
      </header>
      <div class="main-body"><div class="page-heading"><div><p class="eyebrow">${kicker}</p><h1>${title}${state.page==='Dashboard'?'<span>.</span>':''}</h1><p>${description}</p></div><div class="zone">${icon('globe',16)} IST <span>UTC+05:30</span></div></div>
        <div id="page-content">${renderPage()}</div>
      </div>
    </main>
    <nav class="mobile-nav" aria-label="Mobile navigation">${navigation.slice(0,2).map(navButton).join('')}${button('<span>Create</span>','compose','plus','mobile-create')}${navButton(navigation[3])}${button('<span>More</span>','more','layers','')}${''}</nav>
  </div>`;
}
function redraw() { document.querySelector('#page-content').innerHTML = renderPage(); }
async function refresh() {
  const version = ++loadVersion;
  state.loading = true;
  state.error = '';
  redraw();
  try {
    const user=state.user;
    const [data,instagram,jobs]=await Promise.all([loadData(user),
      user ? instagramAction('status').catch(()=>null) : null,
      user ? instagramJobs().catch(()=>[]) : []]);
    if (version === loadVersion) {
      state.data=data;
      state.instagram=instagram;
      state.instagramJobs=new Map(jobs.map(job=>[job.post_id,job]));
    }
  } catch(error) {
    if (version === loadVersion) state.error = error.message ?? 'Could not load your workspace.';
  } finally {
    if (version === loadVersion) { state.loading = false; redraw(); }
  }
}
function openDialog(title, content, name) {
  activeDialog = name;
  dialog.innerHTML = `<div class="modal-head"><h2 id="dialog-title">${title}</h2>${button('','close','x','liquid icon-button','aria-label="Close dialog"')}</div>${content}`;
  dialog.setAttribute('aria-labelledby','dialog-title');
  if (!dialog.open) dialog.showModal();
}
function composer(post, preferredFormat, day) {
  const defaultTime = indiaDate(new Date(Date.now() + 3_600_000));
  const when = post?.scheduled_at ? indiaDate(new Date(post.scheduled_at)) : day ? day+'T10:00' : defaultTime;
  const mediaOptions = state.data.media.map(m=>`<option value="${escape(m.id)}" ${post?.media_id===m.id?'selected':''}>${escape(m.name)}</option>`).join('');
  const job=post?.instagram_auto ? state.instagramJobs.get(post.id) : null;
  const automatic=`<fieldset><legend>Instagram delivery</legend>
    <label class="channel-option"><input type="checkbox" name="instagram_auto" ${post?.instagram_auto?'checked':''}
      ${connectedInstagram() || post?.instagram_auto?'':'disabled'}> Publish this Reel automatically</label>
    <p class="meta">${connectedInstagram()?`Instagram account @${escape(state.instagram.account.username)} · Reel format, Instagram channel and MP4 or MOV video required.`:
      'Connect a professional Instagram account in Social Accounts to enable automatic publishing.'}</p>
    ${job?.error?`<p class="form-error">${escape(job.error)}</p>`:''}
    ${job?.state==='review'?`<p class="meta">Check your Instagram profile, then record what happened.</p>
    ${button('Reel was published','instagramReview',null,'liquid small',`data-id="${escape(post.id)}" data-value="published"`)}
    ${button('Reel was not published','instagramReview',null,'liquid small',`data-id="${escape(post.id)}" data-value="failed"`)}`:''}
    </fieldset>`;
  const delivery = post?.scheduled_at ? `<details class="delivery"><summary>Update delivery results</summary><p class="meta">Record each channel’s result after publishing manually.</p>${post.channels.filter(id=>id!=='instagram'||!post.instagram_auto).map(id=>`<label>${channelBadge(id,true)}<select name="result-${id}">${statuses.slice(1).map(s=>`<option ${(post.results[id]??'Scheduled')===s?'selected':''}>${s}</option>`).join('')}</select></label>`).join('')}</details>`:'';
  openDialog(post?'Edit post':'Create a post',`<form id="compose-form" data-id="${escape(post?.id)}">
    <div class="form-grid"><label>Title<input name="title" required maxlength="100" placeholder="e.g. Shoulder mobility tips" value="${escape(post?.title)}"></label>
    <label>Format<select name="format">${formats.map(f=>`<option ${(post?.format??preferredFormat)===f?'selected':''}>${f}</option>`).join('')}</select></label></div>
    <label>Caption<textarea name="caption" maxlength="5000" rows="4" placeholder="Write your caption…">${escape(post?.caption)}</textarea></label>
    <label>Media<select name="media_id"><option value="">No media attached</option>${mediaOptions}</select></label>
    <fieldset><legend>Publishing channels</legend><div class="channel-options">${Object.keys(channels).map(id=>`<label class="channel-option"><input type="checkbox" value="${id}" name="channels" ${post?.channels.includes(id)?'checked':''}>${channelBadge(id,true)}</label>`).join('')}</div></fieldset>
    <div class="form-grid schedule-grid"><label>Scheduled date and time (IST)<input type="datetime-local" name="when" value="${when}"></label>
    ${post?'':`<label>Repeat<select name="repeatDays"><option value="0">Does not repeat</option><option value="1">Daily</option><option value="7">Weekly</option></select></label><label id="repeat-count" hidden>Number of occurrences<input type="number" name="count" min="1" max="30" value="7"></label>`}</div>
    ${state.user?automatic:''}${delivery}<p class="form-error submit-error" role="alert"></p>
    ${post?`<div class="post-tools">${post.caption?button('Copy caption','copy',null,'liquid small',`data-id="${escape(post.id)}"`):''}${post.media_id?button('Open media','media','image','liquid small',`data-id="${escape(post.media_id)}"`):''}${button('Delete post','delete',null,'liquid danger small',`data-id="${escape(post.id)}"`)}</div>`:''}
    <div class="modal-actions"><button class="liquid" name="mode" value="draft">Save draft</button><button class="primary" name="mode" value="schedule">${icon('calendar',17)}${post?.scheduled_at?'Save changes':'Schedule post'}</button></div>
  </form>`,'compose');
}
async function mediaDialog(media) {
  if (!media) throw new Error('This media is unavailable.');
  const loading = '<p id="media-preview" class="empty">Loading media…</p>';
  openDialog(escape(media.name), media.theme ? art(media) : loading, 'media');
  if (media.theme) return;
  const url = await mediaUrl(state.user,media);
  const target = dialog.querySelector('#media-preview');
  if (!target || !dialog.open) { if (url.startsWith('blob:')) URL.revokeObjectURL(url); return; }
  if (url.startsWith('blob:')) activeObjectUrl = url;
  const node = document.createElement(media.type.startsWith('video')?'video':'img');
  if (node.tagName === 'VIDEO') { node.controls=true; node.playsInline=true; }
  else node.alt = media.name;
  node.src = url;
  node.className = 'preview-media';
  const link = document.createElement('a');
  link.className='liquid'; link.textContent='Open file'; link.href=url;
  link.target='_blank'; link.rel='noopener noreferrer';
  target.replaceWith(node,link);
}
function go(page) {
  const hash = '#'+encodeURIComponent(page);
  if (location.hash !== hash) location.hash=hash;
  else { state.page=page; render(); }
}
function shiftPeriod(step) {
  if (state.calendar==='Month' && state.page==='Calendar') {
    const [year,month] = indiaDate(state.day).slice(0,7).split('-').map(Number);
    state.day=new Date(Date.UTC(year,month-1+step,1,12));
  } else state.day=dateShift(state.day,step*7);
  redraw();
}
window.addEventListener('hashchange', () => {
  try { state.page=route(); } catch { state.page='Dashboard'; }
  if (state.page!=='Queue') { state.query=''; state.filter='All'; }
  render();
});
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  if (activeObjectUrl) URL.revokeObjectURL(activeObjectUrl);
  activeObjectUrl=null;
  activeDialog='';
});
dialog.addEventListener('cancel', event => { if (mutating) event.preventDefault(); });
dialog.addEventListener('change', event => {
  if (event.target.name === 'repeatDays') document.querySelector('#repeat-count').hidden = !Number(event.target.value);
});
document.addEventListener('click', async event => {
  const el = event.target.closest('[data-action]');
  if (!el || mutating) return;
  const {action,id,value,date,format} = el.dataset;
  try {
    switch(action) {
      case 'compose': composer(null,format,date); break;
      case 'edit': composer(findPost(id)); break;
      case 'close': dialog.close(); break;
      case 'today': state.day=new Date(); redraw(); break;
      case 'prev': shiftPeriod(-1); break;
      case 'next': shiftPeriod(1); break;
      case 'calendarMode': state.calendar=value; redraw(); break;
      case 'filter': state.filter=value; go('Queue'); break;
      case 'clearSearch': state.query=''; render(); break;
      case 'settings': go('Settings'); break;
      case 'reload': await refresh(); break;
      case 'instagramConnect': {
        const target=new URL((await instagramAction('connect')).url);
        if (target.origin!=='https://www.instagram.com' || target.pathname!=='/oauth/authorize') throw new Error('Instagram authorization URL is unavailable.');
        location.assign(target.href);
        break;
      }
      case 'instagramDisconnect':
        await instagramAction('disconnect'); await refresh(); announce('Instagram disconnected.'); break;
      case 'instagramReview':
        await resolveInstagramReview(id,value==='published'); dialog.close(); await refresh(); announce('Instagram result recorded.'); break;
      case 'copy': await navigator.clipboard.writeText(findPost(id).caption); announce('Caption copied.'); break;
      case 'media': await mediaDialog(findMedia(id)); break;
      case 'delete':
        openDialog('Delete this post?',`<form id="delete-form" data-id="${escape(id)}"><p>This occurrence will be removed from your calendar and queue.</p><p class="form-error" role="alert"></p><div class="modal-actions">${button('Cancel','close',null,'liquid')}<button class="primary">Delete post</button></div></form>`,'delete'); break;
      case 'upload':
        openDialog('Upload media',`<form id="upload-form"><label>Choose an image or video<input type="file" name="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" required></label><p class="meta">JPG, PNG, WebP, MP4, MOV or WebM · Up to 50 MB</p><p class="form-error" role="alert"></p><div class="modal-actions"><button class="primary">${icon('upload',17)}Upload file</button></div></form>`,'upload'); break;
      case 'more':
        openDialog('Workspace',`<nav class="more-nav" aria-label="More pages">${navigation.slice(2).map(navButton).join('')}</nav>`,'more'); break;
      case 'signin':
        openDialog('Sign in to your workspace',`<form id="auth-form"><label>Email<input type="email" name="email" autocomplete="email" required></label><label>Password<input type="password" name="password" autocomplete="current-password" required></label><p class="form-error" role="alert"></p><div class="modal-actions"><button class="primary">Sign in</button></div></form>`,'auth'); break;
      case 'signout': {
        const {error} = await supabase.auth.signOut();
        if (error) throw error;
        announce('Signed out.');
        break;
      }
    }
  } catch (error) { announce(error.message ?? 'The action could not be completed.'); }
});
dialog.addEventListener('click', event => {
  if (activeDialog==='more' && event.target.closest('a')) dialog.close();
});
document.addEventListener('submit', async event => {
  const form = event.target;
  event.preventDefault();
  if (form.id==='search-form') {
    state.query=String(new FormData(form).get('query')).trim();
    state.filter='All';
    go('Queue');
    return;
  }
  if (!['compose-form','upload-form','delete-form','auth-form'].includes(form.id) || mutating) return;
  mutating = true;
  const data = new FormData(form,event.submitter);
  const controls = [...form.querySelectorAll('button')];
  controls.forEach(control=>control.disabled=true);
  form.setAttribute('aria-busy','true');
  const errorText = form.querySelector('.submit-error, .form-error[role=alert]');
  errorText.textContent = '';
  try {
    const user = state.user;
    if (form.id==='compose-form') {
      const post = findPost(form.dataset.id);
      const schedule = data.get('mode') === 'schedule';
      const edit = post ? {...post, results:Object.fromEntries(post.channels.map(id=>[id,data.get('result-'+id) ?? post.results[id]]).filter(([,result])=>result&&result!=='Scheduled'))} : null;
      const posts = makeOccurrences({title:data.get('title'),caption:data.get('caption'),format:data.get('format'),
        channels: data.getAll('channels'), media_id:data.get('media_id'), when:data.get('when'),schedule,
        repeatDays:data.get('repeatDays'),count:data.get('count'),edit});
      if (user && (data.has('instagram_auto') || post?.instagram_auto)) {
        const enabled=schedule && data.has('instagram_auto');
        for (const occurrence of posts) occurrence.instagram_auto=enabled;
      }
      await savePosts(user, posts, Boolean(post));
      announce(post?'Post updated.':schedule ? `${posts.length} ${posts.length===1?'post':'posts'} scheduled.`:'Draft saved.');
    } else if (form.id==='upload-form') {
      await addMedia(user,data.get('file'));
      announce('Media uploaded.');
    } else if (form.id==='delete-form') {
      await removePost(user,form.dataset.id);
      announce('Post deleted.');
    } else {
      const {error} = await supabase.auth.signInWithPassword({email:data.get('email'),password:data.get('password')});
      if (error) throw error;
      announce('Signed in.');
    }
    dialog.close();
    if (form.id!=='auth-form') await refresh();
  } catch(error) {
    errorText.textContent = error.message ?? 'This action could not be completed.';
  } finally {
    mutating = false;
    controls.forEach(control=>control.disabled=false);
    form.removeAttribute('aria-busy');
  }
});
render();
const callbackResult=new URL(location.href).searchParams.get('instagram');
if (callbackResult) {
  const cleanUrl=new URL(location.href);
  cleanUrl.searchParams.delete('instagram');
  history.replaceState(null,'',cleanUrl);
  announce(callbackResult==='connected'?'Instagram connected.':
    callbackResult==='cancelled'?'Instagram authorization cancelled.':'Instagram could not be connected. Check permissions and try again.');
}
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && state.user && !mutating) refresh();
});
setInterval(()=>{
  if (!document.hidden && !dialog.open && state.user && !mutating && !state.loading &&
      [...state.instagramJobs.values()].some(job=>['queued','processing','publishing'].includes(job.state))) refresh();
},60_000);
if (supabase) {
  supabase.auth.onAuthStateChange((_event, session) => {
    const first = !state.authReady;
    const user = session?.user ?? null;
    const changed = user?.id !== state.user?.id;
    state.authReady=true;
    state.user=user;
    if (first || changed) {
      state.data={posts:[],media:[]};
      state.instagram=null;
      state.instagramJobs=new Map();
      if (changed && dialog.open && activeDialog!=='auth') dialog.close();
      render();
      setTimeout(refresh,0);
    }
  });
} else refresh();
