export const channels = {
  instagram: { name: 'Instagram', short: 'IG', color: '#ff86be', url: 'https://www.instagram.com/' },
  facebook: { name: 'Facebook Page', short: 'FB', color: '#78baff', url: 'https://www.facebook.com/' },
  profile: { name: 'Facebook Profile', short: 'FP', color: '#a0c2ff', url: 'https://www.facebook.com/' },
  youtube: { name: 'YouTube', short: 'YT', color: '#ff898b', url: 'https://studio.youtube.com/' },
  google: { name: 'Google Business', short: 'GB', color: '#93e7b7', url: 'https://business.google.com/' },
  threads: { name: 'Threads', short: 'TH', color: '#d4ccff', url: 'https://www.threads.com/' },
};
export const statuses = ['Draft', 'Scheduled', 'Published', 'Failed'];
export const formats = ['Post', 'Reel', 'Image'];
export const dayMs = 86_400_000;
const indiaOffset = 330 * 60_000;

export function indiaDate(date = new Date()) {
  return new Date(date.getTime() + indiaOffset).toISOString().slice(0, 16);
}
export function parseIndia(value) {
  const parsed = new Date(value + '+05:30');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || indiaDate(parsed) !== value) {
    throw new Error('Choose a valid date and time in IST.');
  }
  return parsed;
}
export function dateShift(date, days) {
  return new Date(date.getTime() + days * dayMs);
}
export function weekStart(date) {
  const calendarDay = indiaDate(date).slice(0, 10);
  const weekday = new Date(calendarDay + 'T12:00:00Z').getUTCDay();
  return parseIndia(calendarDay + 'T00:00').getTime() - ((weekday + 6) % 7) * dayMs;
}
export function formatDate(date, options) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options }).format(new Date(date));
}
export function postStatus(post) {
  if (!post.scheduled_at) return 'Draft';
  const states = post.channels.map(channel => post.results[channel] || 'Scheduled');
  if (states.includes('Scheduled')) return 'Scheduled';
  return states.includes('Failed') ? 'Failed' : 'Published';
}
export function makeOccurrences(input, now = new Date(), uuid = () => crypto.randomUUID()) {
  const title = input.title.trim();
  const caption = input.caption.trim();
  if (!title || title.length > 100 || caption.length > 5000 || !formats.includes(input.format)) {
    throw new Error('Enter a title of up to 100 characters and a caption of up to 5,000 characters.');
  }
  const selected = [...new Set(input.channels)];
  if (selected.some(channel => !Object.hasOwn(channels, channel))) throw new Error('Select a supported channel.');
  if (input.schedule && !selected.length) throw new Error('Select at least one channel.');
  const first = input.schedule ? parseIndia(input.when) : null;
  if (first && +first <= +now && (!input.edit || +first !== +new Date(input.edit.scheduled_at))) {
    throw new Error('Choose a future time in IST.');
  }
  const repeatDays = Number(input.repeatDays || 0);
  const count = first && repeatDays && !input.edit ? Number(input.count) : 1;
  if (![0, 1, 7].includes(repeatDays) || !Number.isInteger(count) || count < 1 || count > 30) {
    throw new Error('Choose up to 30 occurrences with a daily or weekly repeat.');
  }
  const series_id = input.edit?.series_id ?? (count > 1 ? uuid() : null);
  return Array.from({ length: count }, (_, index) => ({
    id: input.edit?.id ?? uuid(),
    title, caption, format: input.format, channels: selected,
    media_id: input.media_id || null,
    series_id,
    scheduled_at: first ? dateShift(first, repeatDays * index).toISOString() : null,
    results: first ? Object.fromEntries(selected.filter(channel => input.edit?.results[channel]).map(channel => [channel, input.edit.results[channel]])) : {},
    created_at: input.edit?.created_at ?? now.toISOString(),
  }));
}

export function sortPosts(posts) {
  return [...posts].sort((a,b) => (a.scheduled_at ?? a.created_at).localeCompare(b.scheduled_at ?? b.created_at));
}
export function demoData(now = new Date()) {
  const monday = new Date(weekStart(now));
  const samples = [
    ['Knee mobility routine', 'Three gentle movements to keep your knees moving. Try the routine with guidance from your physiotherapist. #Amritsar', 'Reel', ['instagram'], 0, 10, 'mobility', 'Published'],
    ['Back care at your desk', 'Take a movement break. Save these tips for your next workday.', 'Post', ['facebook'], 1, 14, 'posture', 'Published'],
    ['A tour of our clinic', 'Take a look at our consultation, rehabilitation and exercise spaces.', 'Reel', ['youtube'], 2, 12, 'clinic', 'Scheduled'],
    ['Shoulder mobility tips', 'Small steps toward more comfortable movement. Book an assessment on Sultanwind Road, Amritsar.', 'Reel', ['instagram','facebook'], 3, 10, 'mobility', 'Scheduled'],
    ['Your first physio visit', 'Here is what to expect when you come in for an assessment.', 'Image', ['google'], 4, 16, 'clinic', 'Scheduled'],
    ['Home exercise reminders', 'Set aside a few minutes for your prescribed home exercise routine.', 'Post', ['threads'], 5, 12, 'recovery', 'Failed'],
    ['Meet the team', '', 'Post', ['facebook'], 6, 10, 'clinic', 'Draft'],
  ];
  const posts = samples.map(([title,caption,format,selected,day,hour,media_id,state], index) => ({
    id: 'sample-' + index, title, caption, format, channels: selected, media_id, series_id: null,
    scheduled_at: state === 'Draft' ? null : new Date(+monday + day * dayMs + hour * 3_600_000).toISOString(),
    results: ['Published','Failed'].includes(state) ? Object.fromEntries(selected.map(channel => [channel,state])) : {},
    created_at: monday.toISOString(),
  }));
  const media = [
    ['mobility','Mobility routine','motion','Reel cover'],
    ['posture','Better posture','posture','Post cover'],
    ['clinic','Clinic tour','clinic','Reel cover'],
    ['recovery','Recovery tips','recovery','Post cover'],
  ].map(([id,name,theme,label]) => ({ id,name,theme,label,type:'image',created_at:monday.toISOString() }));
  return {posts,media};
}
