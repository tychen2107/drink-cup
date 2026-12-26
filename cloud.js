import {initializeApp} from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import {getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut} from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';
import {initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, writeBatch, runTransaction} from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js';
import {records, journal, changes} from './cloud-data.js?v=10';

const app = initializeApp({
  apiKey: 'AIzaSyDuPHKM1xOgbjjDnzDi_U99TVb35pjaX50',
  authDomain: 'drink-cup-8ea0f.firebaseapp.com',
  projectId: 'drink-cup-8ea0f',
  storageBucket: 'drink-cup-8ea0f.firebasestorage.app',
  messagingSenderId: '952192730171',
  appId: '1:952192730171:web:fac6c8bce16faa468e481e'
});
const auth = getAuth(app);
const db = initializeFirestore(app, {localCache: persistentLocalCache({tabManager: persistentMultipleTabManager()})});
const ui = window.drinkJournal;
const status = document.querySelector('#cloud-status');
const account = document.querySelector('#cloud-account');
const migration = document.querySelector('#cloud-migrate');
let unsubscribe, collectionRef, previous, ready = false, pending = false, importing = false;

function show(message) {
  status.textContent = message;
}

function explain(error) {
  if (error.code === 'auth/unauthorized-domain') return '登入網址尚未授權';
  if (error.code === 'auth/operation-not-allowed') return 'Firebase 尚未開啟 Google 登入';
  if (error.code === 'permission-denied') return '同步權限未開通，請確認 Firestore 規則';
  return '操作未完成，請確認網路後重試';
}

function write(next) {
  if (!ready) return;
  const updates = changes(previous, next);
  if (!updates.length) return;
  const batch = writeBatch(db);
  for (const [id, record] of updates) batch.set(doc(collectionRef, id), record);
  previous = next;
  pending = true;
  show('待同步');
  batch.commit().catch(error => {
    show(explain(error));
    ui.notify('這次變更未能同步，請確認設定後重試');
  });
}

async function merge(source) {
  if (!ready || importing || pending || !auth.currentUser) throw new Error('Sync is not ready');
  importing = true;
  account.disabled = migration.disabled = true;
  const target = collectionRef;
  try {
    const entries = [...records(source)];
    for (let i = 0; i < entries.length; i += 10) {
      const group = entries.slice(i, i + 10);
      await runTransaction(db, async transaction => {
        const refs = group.map(([id]) => doc(target, id));
        const existing = await Promise.all(refs.map(ref => transaction.get(ref)));
        existing.forEach((snapshot, index) => {
          if (!snapshot.exists()) transaction.set(refs[index], group[index][1]);
        });
      });
    }
  } finally {
    importing = false;
    account.disabled = migration.disabled = false;
  }
}

ui.cloud = {
  save(data) { write(records(data)); },
  restore: merge
};
account.onclick = async () => {
  if (auth.currentUser && pending) {
    ui.notify('還有變更待同步，請連線後再登出');
    return;
  }
  account.disabled = true;
  try {
    if (auth.currentUser) await signOut(auth);
    else await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (error) {
    show(explain(error));
  } finally {
    account.disabled = false;
  }
};
migration.onclick = async () => {
  if (!confirm('把這台裝置的本機紀錄匯入目前帳號？已有的雲端紀錄會保留。')) return;
  try {
    const uid = auth.currentUser.uid;
    await merge(ui.local());
    try { localStorage.setItem('drinkjournal-migrated-' + uid, '1'); } catch {}
    migration.hidden = true;
    ui.notify('本機紀錄已匯入');
  } catch (error) {
    ui.notify(explain(error));
  }
};

onAuthStateChanged(auth, user => {
  unsubscribe?.();
  ready = pending = false;
  migration.hidden = true;
  account.disabled = false;
  account.textContent = user ? '登出' : 'Google 登入';
  if (!user) {
    ui.useLocal();
    show('本機模式');
    return;
  }

  ui.wait();
  show('正在讀取雲端紀錄…');
  collectionRef = collection(db, 'drinkCupUsers', user.uid, 'records');
  unsubscribe = onSnapshot(collectionRef, {includeMetadataChanges: true}, snapshot => {
    if (auth.currentUser?.uid !== user.uid) return;
    if (!ready && snapshot.empty && snapshot.metadata.fromCache) return;
    const initial = !ready;
    const start = ready ? ui.currentStart() : ui.today();
    const next = journal(snapshot.docs.map(item => item.data()), start);
    const incoming = records(next);
    const changed = initial || changes(previous, incoming).length > 0;
    previous = incoming;
    ready = true;
    pending = snapshot.metadata.hasPendingWrites;
    if (changed) ui.useCloud(next, initial);
    show(pending ? '待同步' : snapshot.metadata.fromCache ? '離線紀錄' : '已同步');
    if (!snapshot.metadata.fromCache && !importing) {
      const local = ui.local();
      let migrated = false;
      try { migrated = localStorage.getItem('drinkjournal-migrated-' + user.uid) === '1'; } catch {}
      migration.hidden = migrated || !(local.entries.length || local.favs.length ||
        Object.keys(local.notes).length || Object.keys(local.nodrink).length || Object.keys(local.tasteTips||{}).length || local.theme);
    }
  }, error => {
    ready = pending = false;
    ui.useLocal();
    show(explain(error));
  });
});
