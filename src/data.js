import { createClient } from '@supabase/supabase-js';
import { demoData } from './model.js';

const endpoint = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const demoKey = 'fsm-demo-v1';
export const supabase = endpoint && publishableKey ? createClient(endpoint, publishableKey) : null;
const cloudDb = () => supabase.schema('fsm');
const bucket = 'fsm-media';

function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}

function localFiles() {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('fsm-media-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function fileOperation(mode, operation) {
  const db = await localFiles();
  try {
    return await new Promise((resolve,reject) => {
      const transaction = db.transaction('files',mode);
      const request = operation(transaction.objectStore('files'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}
function localData() {
  const existing = localStorage.getItem(demoKey);
  return existing ? JSON.parse(existing) : demoData();
}
function saveLocal(data) {
  localStorage.setItem(demoKey, JSON.stringify(data));
}
export async function instagramAction(action) {
  const {data,error}=await supabase.auth.getSession();
  if (error || !data.session) throw new Error('Sign in to connect Instagram.');
  const response=await fetch(endpoint+'/functions/v1/instagram?action='+action,{
    method:'POST', signal:AbortSignal.timeout(6000),
    headers:{ apikey:publishableKey, Authorization:'Bearer '+data.session.access_token },
  });
  const body=await response.json();
  if (!response.ok) throw new Error(body.error ?? body.message ?? 'Instagram setup is unavailable.');
  return body;
}
export async function instagramJobs() {
  return checked(await cloudDb().rpc('instagram_job_status'));
}
export async function resolveInstagramReview(post, published) {
  return checked(await cloudDb().rpc('instagram_resolve_review',{post,published}));
}

export async function loadData(user) {
  if (!user) return localData();
  const [posts,media] = await Promise.all([
    cloudDb().from('posts').select('*').order('created_at', { ascending: false }),
    cloudDb().from('media').select('*').order('created_at', { ascending: false }),
  ]);
  return { posts: checked(posts), media: checked(media) };
}
export async function savePosts(user, posts, existing) {
  if (user) {
    if (existing) {
      const {id, ...changes} = posts[0];
      checked(await cloudDb().from('posts').update(changes).eq('id',id).select('id').single());
    } else {
      checked(await cloudDb().from('posts').insert(posts));
    }
    return;
  }
  const data = localData();
  const ids = new Set(posts.map(post => post.id));
  data.posts = data.posts.filter(post => !ids.has(post.id)).concat(posts);
  saveLocal(data);
}
export async function removePost(user,id) {
  if (user) {
    checked(await cloudDb().from('posts').delete().eq('id',id).select('id').single());
    return;
  }
  const data = localData();
  data.posts = data.posts.filter(post => post.id !== id);
  saveLocal(data);
}
const types = {
  'image/jpeg':'jpg','image/png':'png','image/webp':'webp',
  'video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm',
};
export async function addMedia(user,file) {
  if (!Object.hasOwn(types,file.type)) throw new Error('Choose a JPG, PNG, WebP, MP4, MOV or WebM file.');
  if (!file.size || file.size > 50 * 1024 * 1024) throw new Error('Choose a file between 1 byte and 50 MB.');
  const id = crypto.randomUUID();
  const media = { id, name:file.name.slice(0,200), type:file.type,
    created_at:new Date().toISOString(), size_bytes:file.size };
  if (user) {
    media.object_path = user.id + '/' + id + '.' + types[file.type];
    checked(await supabase.storage.from(bucket).upload(media.object_path,file));
    try {
      checked(await cloudDb().from('media').insert(media));
    } catch (error) {
      const cleanup = await supabase.storage.from(bucket).remove([media.object_path]);
      if (cleanup.error) console.error('Could not remove unlinked upload', cleanup.error.message);
      throw error;
    }
  } else {
    await fileOperation('readwrite',store => store.put(file,id));
    const data = localData();
    try {
      data.media.unshift(media);
      saveLocal(data);
    } catch (error) {
      await fileOperation('readwrite',store => store.delete(id));
      throw error;
    }
  }
}
export async function mediaUrl(user,media) {
  if (user) {
    const result = checked(await supabase.storage.from(bucket).createSignedUrl(media.object_path,900));
    return result.signedUrl;
  }
  const file = await fileOperation('readonly',store => store.get(media.id));
  if (!file) throw new Error('This file is no longer available on this device.');
  return URL.createObjectURL(file);
}
