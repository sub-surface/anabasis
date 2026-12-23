// The one thing kept between visits: the last picture. In private windows and
// other places without IndexedDB it quietly remembers nothing.

function run(mode, act) {
  return new Promise(resolve => {
    try {
      const open = indexedDB.open('anabasis', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('kept')
      open.onerror = open.onblocked = () => resolve()
      open.onsuccess = () => {
        const db = open.result
        const tx = db.transaction('kept', mode)
        const request = act(tx.objectStore('kept'))
        tx.oncomplete = tx.onabort = () => {
          db.close()
          resolve(tx.error ? undefined : request.result)
        }
      }
    } catch {
      resolve()
    }
  })
}

export const memory = {
  get: () => run('readonly', s => s.get('picture')),
  put: record => run('readwrite', s => s.put(record, 'picture')),
  clear: () => run('readwrite', s => s.delete('picture')),
}
