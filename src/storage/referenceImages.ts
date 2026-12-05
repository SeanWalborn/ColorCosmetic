import type { ColorRevision } from '../data/revisions';
export interface ImageAssociation {
  linkedColorId: string;
  selectionId: string;
  sampleRevisionId: string;
  manufacturer: string;
  sampleNotes: string;
}
export interface ReferenceImage {
  id: string;
  colorId: string;
  blob: Blob;
  filename: string;
  description: string;
  revision: ColorRevision;
  uploadedAt: string;
  association?: ImageAssociation;
}
function database(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('color-cosmetics-references',2);
    request.onupgradeneeded = event => {
      const store = event.oldVersion === 0
        ? request.result.createObjectStore('images', { keyPath: 'id' })
        : request.transaction!.objectStore('images');
      if (event.oldVersion === 0) store.createIndex('colorId', 'colorId');
      store.createIndex('linkedColorId', 'association.linkedColorId');
      store.createIndex('selectionId', 'association.selectionId');
      store.createIndex('sampleRevisionId', 'association.sampleRevisionId');
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('Close other Color Cosmetics tabs and retry.'));
  });
}
async function queryImages(index: string, value: string): Promise<ReferenceImage[]> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('images', 'readonly');
      const request = tx.objectStore('images').index(index).getAll(value);
      request.onsuccess = () => resolve(request.result as ReferenceImage[]);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function loadImages(colorId: string, selectionId?: string): Promise<ReferenceImage[]> {
  const [owned, linked] = selectionId
    ? [[], await queryImages('selectionId', selectionId)]
    : await Promise.all([queryImages('colorId', colorId), queryImages('linkedColorId', colorId)]);
  return [...new Map([...owned, ...linked].map(image => [image.id, image])).values()]
    .filter(image => !selectionId || image.association?.linkedColorId === colorId)
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function loadSampleImages(revisionId: string) {
  return queryImages('sampleRevisionId', revisionId);
}
export async function saveImages(images:ReferenceImage[]):Promise<void> {
  const db=await database();
  try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction('images','readwrite');images.forEach(image=>tx.objectStore('images').put(image));tx.oncomplete=()=>{window.dispatchEvent(new Event('color-cosmetics-images'));resolve();};tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
}
export async function deleteImage(id:string):Promise<void> {
  const db=await database();
  try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction('images','readwrite');tx.objectStore('images').delete(id);tx.oncomplete=()=>{window.dispatchEvent(new Event('color-cosmetics-images'));resolve();};tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
}
export function storageMessage(error:unknown) {
  return error instanceof DOMException && error.name==='QuotaExceededError' ? 'Browser storage is full. Remove a reference image or choose a smaller file, then retry.' : 'Images could not be saved or loaded in this browser. Check browser storage permissions and retry.';
}

export async function resetReferenceImages() {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('images', 'readwrite');
      transaction.objectStore('images').clear();
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
